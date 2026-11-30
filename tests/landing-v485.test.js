// landing-v485.test.js — the META hero card's 3-row summary ledger is replaced with a 5-row per-fill
// trade table in the in-app style (BTO / STO / BTC / STC pills; Entered, Expiry, Strike, Premium,
// Shares, Total, Fees, Captured). Rows are a newest-first excerpt of the /demo META seed as of
// 30 Nov 2026, figures taken from pmccTradeEvents / OPTS.legPnL. No Edit, PPD or To strike.
// Phone hero stays compact, no overflow at 360.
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
const F=new Function('OPTS',['leapLot','leapLotsFrom','pmccShortsFor','pmccTradeEvents','fmtMoney','fmt2','fmtPrem','fmtDateFull','capturedCellHtml','pmccClosedCaptured'].map(extractFn).join('\n')+'\nlet dateFmt="uk";\nreturn{pmccTradeEvents,fmtMoney,fmt2,fmtPrem,fmtDateFull,pmccClosedCaptured};')(OPTS);
function events(day){const d=env().win.OT_DEMO.seed(day);const m=d.opts.find(o=>o.id==='dl-meta');return F.pmccTradeEvents(m,d.opts);}
function fields(e){
  const closer=e.action==='BTC'||e.action==='EXP'||e.action==='ASN';
  const c=e.leg;let cap='—';
  if(e.action==='STO'&&c&&!e.open&&c.status!=='closed'){const cell=F.pmccClosedCaptured(c);if(cell)cap=cell.html;}
  else if(e.action==='BTC'&&c&&c.status==='closed'){const cell=F.pmccClosedCaptured(c);if(cell)cap=cell.html;}
  return{action:e.action,entered:F.fmtDateFull(e.entered),expiry:closer?'—':(e.expiry?F.fmtDateFull(e.expiry):'—'),
    strike:e.strike?'$'+F.fmt2(e.strike).replace(/\.00$/,''):'—',prem:e.premium?'$'+F.fmtPrem(e.premium):'—',
    shares:e.qty?String(e.qty*100):'—',total:F.fmtMoney(e.total),fees:e.fees?'$'+F.fmt2(e.fees):'—',cap};
}
// Newest-first excerpt: trim, expired $705 STO, BTC then STO of the $690, opening 2× BTO.
function excerpt(day){
  const ev=events(day);
  const pick=ev.filter(e=>
    (e.action==='STC'&&e.kind==='leap')||
    (e.action==='STO'&&e.strike===705)||
    (e.action==='BTC'&&e.strike===690)||
    (e.action==='STO'&&e.strike===690)||
    (e.action==='BTO')
  );
  return pick.map(fields);
}

const DAY='2026-11-30';
test('META seed rows (as of 30 Nov 2026) match the in-app trade events, UK dates, and landing figures',()=>{
  const rows=excerpt(DAY);
  assert.deepEqual(rows.map(r=>r.action),['STC','STO','BTC','STO','BTO']);
  assert.equal(rows[0].total,'$15,799.35');assert.equal(rows[0].entered,'16/11/26');assert.equal(rows[0].expiry,'21/07/28');assert.equal(rows[0].prem,'$158.00');assert.equal(rows[0].fees,'$0.65');assert.equal(rows[0].shares,'100');
  assert.equal(rows[1].strike,'$705');assert.equal(rows[1].total,'$879.35');assert.ok(rows[1].cap.includes('100%')&&rows[1].cap.includes('at $0.00')&&rows[1].cap.includes('+$879.35'));
  assert.equal(rows[2].action,'BTC');assert.equal(rows[2].expiry,'—');assert.equal(rows[2].total,'-$160.65');assert.ok(rows[2].cap.includes('78%')&&rows[2].cap.includes('at $1.60')&&rows[2].cap.includes('+$558.70'));
  assert.equal(rows[3].strike,'$690');assert.equal(rows[3].prem,'$7.20');assert.equal(rows[3].total,'$719.35');assert.equal(rows[3].cap,'—');
  assert.equal(rows[4].action,'BTO');assert.equal(rows[4].shares,'200');assert.equal(rows[4].prem,'$102.00');assert.equal(rows[4].total,'-$20,401.30');assert.equal(rows[4].fees,'$1.30');assert.equal(rows[4].entered,'04/05/26');
});

test('landing: META card carries the 5-row per-fill table inside its /demo link; pills, figures and UK dates match the seed; no Edit/PPD/To strike; desktop only',()=>{
  const s=L.indexOf('<figure class="show">'),e=L.indexOf('</figure>',s);const fig=L.slice(s,e);
  assert.ok(fig.includes('Real cards from the live demo. Demo data.'));
  assert.doesNotMatch(fig,/<button|What if|Edit</);
  const a=fig.slice(fig.indexOf('lp-leap'));const lg=a.slice(a.indexOf('class="ledger"'),a.indexOf('</a>'));assert.ok(lg.length>20,'table inside the META link');
  assert.ok(lg.includes('aria-label="META trades (demo data)"'));
  assert.match(lg,/<span class="ab ab-STC">STC<\/span>/);
  assert.match(lg,/<span class="ab ab-BTO">BTO<\/span>/);
  assert.match(lg,/<span class="ab ab-BTC">BTC<\/span>/);
  assert.equal((lg.match(/<span class="ab ab-STO">STO<\/span>/g)||[]).length,2);
  const heads=[...lg.matchAll(/role="columnheader">([^<]+)</g)].map(m=>m[1]);
  assert.deepEqual(heads,['Action','Entered','Expiry','Strike','Premium','Shares','Total','Fees','Captured']);
  assert.ok(!heads.includes('Edit')&&!heads.includes('PPD')&&!heads.includes('To strike'));
  assert.doesNotMatch(lg,/>PPD<|>To strike<|>Edit</);
  const data=[...lg.matchAll(/<div class="lg-r" role="row">([\s\S]*?)<\/div>/g)];
  assert.equal(data.length,5);
  const rows=excerpt(DAY);
  const plain=t=>t.replace(/<br\s*\/?>/g,' ').replace(/<[^>]+>/g,' ').replace(/&ndash;/g,'–').replace(/\s+/g,' ').trim();
  data.forEach((m,i)=>{
    const t=plain(m[1]),r=rows[i];
    for(const v of [r.action,r.entered,r.expiry,r.strike,r.prem,r.shares,r.total,r.fees])assert.ok(t.includes(v),r.action+' missing '+v+' in '+t);
    if(r.cap!=='—'){assert.ok(t.includes(r.action==='STO'?'100%':'78%'),r.action+' captured pct');}
    else assert.ok(t.includes('—'),r.action+' dash captured');
  });
  assert.ok(lg.includes('class="g"')&&lg.includes('class="r"'));
  assert.match(L,/@media\(max-width:640px\)\{[^]*?\.show \.ledger\{display:none\}/);
  assert.doesNotMatch(L,/6 calls sold|campaign ledger|lg-nar|lg-k/);
});

function serve(){return new Promise(r=>{const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/landing.html';if(u==='/demo'||u==='/app'||u==='/app/')u='/index.html';const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
  s.listen(0,'127.0.0.1',()=>r(s));});}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;

test('browser: 5-row table under META at 1280, hidden and compact hero at 360, no overflow, wrap or NaN on / and /?home',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{for(const[w,ph]of[[1280,false],[360,true]])for(const route of ['/','/?home']){
    const c=await b.newContext({viewport:{width:w,height:900},isMobile:ph,hasTouch:ph,serviceWorkers:'block'});await c.route(BLOCK,r=>r.abort());const p=await c.newPage();
    await p.goto(base+route,{waitUntil:'load'});await p.evaluate(()=>document.fonts.ready);
    const r=await p.evaluate(()=>{const lg=document.querySelector('.show .ledger'),im=document.querySelector('.show img[src*="lp-leap"]'),card=document.querySelector('.show a.lx');
      const rows=lg?[...lg.querySelectorAll('.lg-r:not(.lg-h):not(.lg-more)')].map(x=>x.innerText.replace(/\s+/g,' ').trim()):[];
      const pills=lg?[...lg.querySelectorAll('.ab')].map(x=>x.textContent):[];
      const rowFit=lg?[...lg.querySelectorAll('.lg-r')].every(row=>{const cr=lg.getBoundingClientRect();return[...row.children].every(c=>c.getBoundingClientRect().right<=cr.right+1);}):true;
      return{lgShown:!!lg&&getComputedStyle(lg).display!=='none',below:lg&&im?lg.getBoundingClientRect().top>=im.getBoundingClientRect().bottom-1:false,
        rows,pills,rowFit,ov:document.documentElement.scrollWidth-innerWidth,nan:/NaN/.test(document.body.innerText),
        showH:document.querySelector('.show').getBoundingClientRect().height,
        cardW:card?card.getBoundingClientRect().width:0,lgW:lg?lg.getBoundingClientRect().width:0};});
    assert.equal(r.ov,0,w+route+' overflow');assert.equal(r.nan,false,w+route+' NaN');
    if(!ph){assert.equal(r.lgShown,true);assert.equal(r.below,true);assert.equal(r.rows.length,5);
      assert.deepEqual(r.pills,['STC','STO','BTC','STO','BTO']);
      assert.ok(r.rows[0].includes('$15,799.35')&&r.rows[0].includes('16/11/26'));
      assert.ok(r.rows[1].includes('$705')&&r.rows[1].includes('100%'));
      assert.ok(r.rows[2].includes('78%')&&r.rows[2].includes('-$160.65'));
      assert.ok(r.rows[4].includes('-$20,401.30')&&r.rows[4].includes('200'));
      assert.equal(r.rowFit,true,w+route+' a cell overflowed the table');
      assert.ok(r.lgW<=r.cardW+1,'table wider than the card');}
    else{assert.equal(r.lgShown,false,'no table on phone');assert.ok(r.showH<460,'hero cards stay compact '+r.showH);}
    await c.close();}
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
