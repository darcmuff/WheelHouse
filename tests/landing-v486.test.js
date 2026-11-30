// landing-v486.test.js — the META hero table's 5-row excerpt left +$3,417.40 of expired
// short-call credits off the page (Net at Risk $0 / House Money +$253.50 locked in the header
// did not add up). A muted summary row, computed from the omitted seed events, closes the gap.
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
const F=new Function('OPTS',['leapLot','leapLotsFrom','leapRunLots','leapCampaign','pmccShortsFor','pmccTradeEvents','fmtMoney'].map(extractFn).join('\n')+'\nreturn{pmccTradeEvents,fmtMoney,leapCampaign};')(OPTS);
const DAY='2026-11-30';
const r2=n=>Math.round(n*100)/100;
function campaign(){
  const d=env().win.OT_DEMO.seed(DAY);const m=d.opts.find(o=>o.id==='dl-meta');
  const ev=F.pmccTradeEvents(m,d.opts);
  const shown=ev.filter(e=>
    (e.action==='STC'&&e.kind==='leap')||
    (e.action==='STO'&&e.strike===705)||
    (e.action==='BTC'&&e.strike===690)||
    (e.action==='STO'&&e.strike===690)||
    (e.action==='BTO')
  );
  const omitted=ev.filter(e=>!shown.includes(e));
  const omittedFills=omitted.filter(e=>e.action==='STO'||e.action==='BTC'||(e.action!=='EXP'&&e.total));
  const omittedCash=r2(omitted.reduce((s,e)=>s+(+e.total||0),0));
  const shownCash=r2(shown.reduce((s,e)=>s+(+e.total||0),0));
  const camp=F.leapCampaign(m,d.opts.filter(o=>o.parentLeapId==='dl-meta'));
  return{shown,omitted,omittedFills,omittedCash,shownCash,camp,allCash:r2(shownCash+omittedCash)};
}

test('omitted META short-call fills are four expired STOs totalling +$3,417.40, and that closes the House Money gap',()=>{
  const c=campaign();
  assert.equal(c.omittedFills.length,4);
  assert.deepEqual(c.omittedFills.map(e=>e.strike).sort(),[660,670,680,700]);
  assert.ok(c.omittedFills.some(e=>e.strike===700&&e.entered>'2026-08-21'),'$700 STO is not earlier than the 21/08 row');
  assert.equal(c.omitted.filter(e=>e.action==='EXP').length,5);
  assert.equal(c.omittedCash,3417.4);
  assert.equal(c.shownCash,-3163.9);
  assert.equal(c.allCash,253.5);
  assert.equal(c.camp.houseMoney,true);
  assert.equal(c.camp.houseSurplus,253.5);
  assert.equal(c.camp.netAtRisk,0);
  assert.equal(r2(c.camp.recovered-c.camp.deployed),253.5);
});

test('landing summary row is computed from the omitted seed fills (count + total) and sits between the 21/08 STO and the BTO',()=>{
  const c=campaign();
  const label='+ '+c.omittedFills.length+' other call fills · +'+F.fmtMoney(c.omittedCash);
  assert.equal(label,'+ 4 other call fills · +$3,417.40');
  const fig=L.slice(L.indexOf('<figure class="show">'),L.indexOf('</figure>'));
  const lg=fig.slice(fig.indexOf('class="ledger"'));
  assert.match(lg,/<div class="lg-r lg-more" role="row">/);
  assert.ok(lg.replace(/<[^>]+>/g,'').includes(label),label);
  assert.doesNotMatch(lg,/earlier closed calls/);
  const sto=lg.indexOf('21/08/26'),sum=lg.indexOf('lg-more'),bto=lg.indexOf('ab-BTO');
  assert.ok(sto>=0&&sum>sto&&bto>sum,'summary sits between 21/08 STO and BTO');
});

test('sum of all displayed META rows (five fills + summary) equals House Money locked / Net at Risk to the penny',()=>{
  const c=campaign();
  const fig=L.slice(L.indexOf('<figure class="show">'),L.indexOf('</figure>'));
  const i=fig.indexOf('class="ledger"');const lg=fig.slice(i,fig.indexOf('</a>',i));
  const fills=[...lg.matchAll(/<div class="lg-r" role="row">([\s\S]*?)<\/div>/g)].map(m=>m[1]);
  assert.equal(fills.length,5);
  const totals=fills.map(html=>{
    const body=html.includes('lg-cap')?html.slice(0,html.indexOf('lg-cap')):html;
    const m=body.match(/<span class="[gr]">(-?\$[0-9,]+(?:\.\d{2}))<\/span>/);
    return Number((m?m[1]:'').replace(/[$,]/g,''));
  });
  assert.deepEqual(totals.map(r2),[15799.35,879.35,-160.65,719.35,-20401.3]);
  const more=lg.match(/<div class="lg-r lg-more" role="row">([\s\S]*?)<\/div>/)[1];
  const summary=Number((more.match(/[+\-]?\$[0-9,]+(?:\.\d{2})/)||[''])[0].replace(/[$,]/g,''));
  assert.equal(summary,c.omittedCash);
  const net=r2(totals.reduce((s,n)=>s+n,0)+summary);
  assert.equal(net,c.camp.houseSurplus);
  assert.equal(net,253.5);
  assert.equal(c.camp.netAtRisk,0);
  assert.match(fig,/Net at Risk \$0/);
  assert.equal(r2(net-c.camp.netAtRisk),c.camp.houseSurplus);
});

function serve(){return new Promise(r=>{const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/landing.html';if(u==='/demo'||u==='/app'||u==='/app/')u='/index.html';const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
  s.listen(0,'127.0.0.1',()=>r(s));});}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;

test('browser: muted summary sits between 21/08 STO and BTO at 1280, hidden on the phone, no overflow or NaN',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{for(const[w,ph]of[[1280,false],[360,true]]){
    const c=await b.newContext({viewport:{width:w,height:900},isMobile:ph,hasTouch:ph,serviceWorkers:'block'});await c.route(BLOCK,r=>r.abort());const p=await c.newPage();
    await p.goto(base+'/?home',{waitUntil:'load'});await p.evaluate(()=>document.fonts.ready);
    const r=await p.evaluate(()=>{const lg=document.querySelector('.show .ledger'),more=lg&&lg.querySelector('.lg-more');
      const fills=lg?[...lg.querySelectorAll('.lg-r:not(.lg-h):not(.lg-more)')].map(x=>x.innerText.replace(/\s+/g,' ').trim()):[];
      const sto=lg&&[...lg.querySelectorAll('.lg-r')].find(x=>x.innerText.includes('21/08/26'));
      const bto=lg&&[...lg.querySelectorAll('.lg-r')].find(x=>x.querySelector('.ab-BTO'));
      const between=!!(sto&&more&&bto&&sto.compareDocumentPosition(more)&Node.DOCUMENT_POSITION_FOLLOWING&&more.compareDocumentPosition(bto)&Node.DOCUMENT_POSITION_FOLLOWING);
      const muted=more?getComputedStyle(more).color:'';
      return{shown:!!lg&&getComputedStyle(lg).display!=='none',moreShown:!!more&&getComputedStyle(more).display!=='none',
        more:more?more.innerText.replace(/\s+/g,' ').trim():'',fills:fills.length,between,muted,ov:document.documentElement.scrollWidth-innerWidth,nan:/NaN/.test(document.body.innerText),
        showH:document.querySelector('.show').getBoundingClientRect().height};});
    assert.equal(r.ov,0,w+' overflow');assert.equal(r.nan,false,w+' NaN');
    if(!ph){assert.equal(r.shown,true);assert.equal(r.moreShown,true);assert.equal(r.fills,5);assert.equal(r.between,true);
      assert.equal(r.more,'+ 4 other call fills · +$3,417.40');
      const rgb=r.muted.match(/\d+/g).map(Number);assert.ok(rgb[0]<200&&rgb[1]<200&&rgb[2]<200,'summary should be muted, got '+r.muted);}
    else{assert.equal(r.shown,false);assert.ok(r.showH<460,'hero compact '+r.showH);}
    await c.close();}
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
