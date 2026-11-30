// landing-v484.test.js — the META hero card gets a compact real ledger on desktop (2× $550C buy, the six short-call credits,
// the 1× trim that unlocks House Money), reconciled through the app's own leapCampaign; plus a 6-item capability grid between
// the proof cards and pricing (Marc's copy, verbatim). Pricing stays as it was. Phone hero stays compact, no overflow at 360.
const test=require('node:test');const assert=require('node:assert/strict');
const http=require('http'),fs=require('fs'),path=require('path'),vm=require('vm');
const{chromium}=require('playwright');
const{extractFn}=require('./extract');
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

const OPTS=new Function(extractFn('optionsLib')+'\nreturn optionsLib();')();
const F=new Function('OPTS',['leapLot','leapLotsFrom','leapRunLots','leapCampaign'].map(extractFn).join('\n')+'\nreturn{leapCampaign};')(OPTS);
// The campaign as it stood at the end of a given day: lots up to then, calls opened by then (still open if they closed later).
function asOf(m,sh,day){const Lp=Object.assign({},m,{lots:m.lots.filter(l=>l.date<=day)});
  const ss=sh.filter(s=>s.entryDate<=day).map(s=>{const c=Object.assign({},s);if((c.closeDate||c.expiry)>day)c.status='open';return c;});return F.leapCampaign(Lp,ss);}
const money=n=>(n<0?'-':'')+'$'+Math.abs(n).toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:2});

test('META seed: buy 2×, six calls, then the 1× trim — and it is the trim that takes Net at Risk to $0 (via leapCampaign)',()=>{
  const d=env().win.OT_DEMO.load();const m=d.opts.find(o=>o.id==='dl-meta'),sh=d.opts.filter(o=>o.parentLeapId==='dl-meta');
  const buy=m.lots.find(l=>l.type==='buy'),trim=m.lots.find(l=>l.type==='sell');
  assert.equal(JSON.stringify([buy.qty,buy.price,trim.qty,trim.price]),JSON.stringify([2,102,1,158]));
  const lastCall=sh.map(s=>s.closeDate||s.expiry).sort().pop();assert.ok(trim.date>lastCall,'trim after the last call closed');
  const a=asOf(m,sh,buy.date);assert.equal(a.deployed,20401.3);assert.equal(a.netAtRisk,20401.3);assert.equal(a.openQty,2);
  const pre=asOf(m,sh,lastCall);assert.equal(pre.recovered,4855.45);assert.equal(pre.netAtRisk,15545.85);assert.equal(pre.houseMoney,false);
  const post=asOf(m,sh,trim.date);assert.equal(post.recovered,20654.8);assert.equal(post.netAtRisk,0);assert.equal(post.houseMoney,true);assert.equal(post.houseSurplus,253.5);assert.equal(post.openQty,1);
  assert.equal(r2(post.recovered-pre.recovered),15799.35,'trim proceeds');
  // the six calls: $660–$705, five expired, one bought back
  assert.equal(JSON.stringify(sh.map(s=>s.strike)),'[660,670,680,690,700,705]');assert.equal(sh.filter(s=>s.status==='expired').length,5);assert.equal(sh.filter(s=>s.status==='closed').length,1);
});
const r2=n=>Math.round(n*100)/100;

test('saved demos from v482/v483 get the trim moved after the last call (so the ledger story holds there too)',()=>{
  const e=env(),O=e.win.OT_DEMO,d=O.load();const m=d.opts.find(o=>o.id==='dl-meta');const want=m.lots.find(l=>l.type==='sell').date;
  const old=JSON.parse(JSON.stringify(d));old.opts.find(o=>o.id==='dl-meta').lots.find(l=>l.type==='sell').date='2026-01-01';
  old.trades.push({id:'mine',wheelId:'dw-ko',ticker:'KO',action:'CSP'});
  e.ls._m['optrack-demo:data-v1']=JSON.stringify(old);const a=O.load();
  assert.equal(a.opts.find(o=>o.id==='dl-meta').lots.find(l=>l.type==='sell').date,want);assert.ok(a.trades.some(t=>t.id==='mine'));
});

const ROWS=[['Buy','2× $550C Jul 28 @ $102.00','-$20,401.30','$20,401.30'],
  ['Calls','6 calls sold, $660–$705 · 5 expired, 1 bought back','+$4,855.45','$15,545.85'],
  ['Trim','Sold 1× $550C @ $158.00','+$15,799.35','$0 House Money']];
test('landing: META card carries the 3-row ledger inside its /demo link, figures match the seed maths, no buttons; desktop only',()=>{
  const s=L.indexOf('<figure class="show">'),e=L.indexOf('</figure>',s);const fig=L.slice(s,e);
  assert.doesNotMatch(fig,/<button|What if|Edit</);
  const a=fig.slice(fig.indexOf('lp-leap'));const lg=a.slice(a.indexOf('class="ledger"'),a.indexOf('</a>'));assert.ok(lg.length>20,'ledger inside the META link');
  const txt=lg.replace(/<\/?(b|i)( [^>]*)?>/g,'').replace(/<[^>]+>/g,'|').replace(/&ndash;/g,'–').replace(/\|+/g,'|');
  for(const r of ROWS)for(const v of r)assert.ok(txt.includes(v),v);
  assert.ok(lg.includes('class="neg"')&&lg.includes('class="pos"'));
  assert.match(L,/@media\(max-width:640px\)\{[^]*?\.show \.ledger\{display:none\}/);
  assert.ok(fs.statSync(path.join(A,'img','lp-leap.webp')).size<40000);
});

const CAPS=[['Auto-updating option prices','Live marks across open puts, calls, and LEAPs on Pro, so you never hand-type option prices into a spreadsheet again.'],
 ['No broker login required','Never hand over brokerage passwords. Import CSVs from IBKR, Schwab, Fidelity, Robinhood, tastytrade, and Webull, or drop in screenshots/PDFs with SmartScan.'],
 ['Grok Bot auto-logging','Run OpTrack Bot through your own Grok Bot account to read broker trade confirmation emails and log fills automatically, without handing OpTrack your inbox or broker credentials.'],
 ['Full Wheel cycle tracking','Connects CSPs, assignment, share lots, covered calls, dividends, and fees into one cycle with honest AROC.'],
 ['LEAP "What if?" modelling','Stress-test stock moves, breakevens, and trim targets before you place the order.'],
 ['Portfolio view & reports','Track realised income by month, win rate, and closed cycles ready for review or tax prep.']];
test('capability grid: six items, Marc\'s copy verbatim, between the proof cards and pricing; pricing unchanged',()=>{
  const i=s=>L.indexOf(s);assert.ok(i('id="proof"')<i('id="caps"')&&i('id="caps"')<i('id="plans"'));
  const g=L.slice(i('id="caps"'),L.indexOf('</section>',i('id="caps"')));
  const items=[...g.matchAll(/<div class="cap"><h3>([^<]*)<\/h3><p>([^<]*)<\/p><\/div>/g)].map(m=>[m[1].replace(/&amp;/g,'&').replace(/&quot;/g,'"'),m[2]]);
  assert.deepEqual(items,CAPS);
  assert.match(L,/\.caps\{display:grid;grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);assert.match(L,/\.caps\{grid-template-columns:1fr\}/);
  assert.equal((L.match(/Save 30%/g)||[]).length,1);
  const free=L.slice(i('id="tier-free"'),L.indexOf('</ul>',i('id="tier-free"')));assert.equal((free.match(/<li/g)||[]).length,5,'Free bullets unchanged');
});

function serve(){return new Promise(r=>{const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/landing.html';if(u==='/demo'||u==='/app'||u==='/app/')u='/index.html';const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
  s.listen(0,'127.0.0.1',()=>r(s));});}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;


test('browser: ledger under META at 1280 (Net at Risk ends $0), grid 3×2 at 1280 and stacked at 360, hero compact at 360, no overflow or NaN on / and /?home',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{for(const[w,ph]of[[1280,false],[360,true]])for(const route of ['/','/?home']){
    const c=await b.newContext({viewport:{width:w,height:900},isMobile:ph,hasTouch:ph,serviceWorkers:'block'});await c.route(BLOCK,r=>r.abort());const p=await c.newPage();
    await p.goto(base+route,{waitUntil:'load'});await p.evaluate(()=>document.fonts.ready);
    const r=await p.evaluate(()=>{const lg=document.querySelector('.show .ledger'),im=document.querySelector('.show img[src*="lp-leap"]');
      const caps=[...document.querySelectorAll('#caps .cap')].map(x=>{const b=x.getBoundingClientRect();return[Math.round(b.left),Math.round(b.top)];});
      return{lgShown:!!lg&&getComputedStyle(lg).display!=='none',below:lg&&im?lg.getBoundingClientRect().top>=im.getBoundingClientRect().bottom-1:false,
        last:lg?lg.querySelector('.lg-r:last-child .lg-nar').textContent.trim():'',caps,ov:document.documentElement.scrollWidth-innerWidth,nan:/NaN/.test(document.body.innerText),
        showH:document.querySelector('.show').getBoundingClientRect().height};});
    assert.equal(r.ov,0,w+route+' overflow');assert.equal(r.nan,false,w+route+' NaN');assert.equal(r.caps.length,6);
    if(!ph){assert.equal(r.lgShown,true);assert.equal(r.below,true);assert.equal(r.last,'$0 House Money');
      assert.equal(new Set(r.caps.slice(0,3).map(x=>x[1])).size,1,'row 1');assert.equal(new Set(r.caps.slice(3).map(x=>x[1])).size,1,'row 2');assert.ok(r.caps[3][1]>r.caps[0][1]);
      assert.equal(new Set(r.caps.map(x=>x[0])).size,3,'3 columns');}
    else{assert.equal(r.lgShown,false,'no ledger on phone');assert.equal(new Set(r.caps.map(x=>x[0])).size,1,'stacked');assert.ok(r.showH<460,'hero cards stay compact '+r.showH);}
    await c.close();}
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
