// landing-v481.test.js — v481 landing: no $NaN pricing (even with a stale cached brand.js), deterministic first-paint prices,
// Free/Pro tier copy, one discount badge, hero/flow, no horizontal overflow at 360/390/1280. X pixel never loads in these tests.
const test=require('node:test');const assert=require('node:assert/strict');
const http=require('http'),fs=require('fs'),path=require('path'),vm=require('vm');
const{chromium}=require('playwright');
const A=path.join(__dirname,'..','app');
const L=fs.readFileSync(path.join(A,'landing.html'),'utf8');
const ctx={window:{}};vm.runInNewContext(fs.readFileSync(path.join(A,'brand.js'),'utf8'),ctx);
const T=require('../app/entitlement.js');const P=ctx.window.BRAND.plans;
// brand.js as cached by the v407 service worker (before plans.prices existed): GBP-era fields only.
const LEGACY_PLANS={currency:'£',priceMonthly:9,priceYearly:79,gating:true,free:{maxWheelTickers:2}};
const LEGACY_BRAND="window.BRAND={name:'OpTrack',tagline:'Options Wheel Tracker',plans:"+JSON.stringify(LEGACY_PLANS)+"};";
const noNaN=(o,label)=>assert.ok(!/NaN|undefined|Infinity/.test(JSON.stringify(o)),label+': '+JSON.stringify(o));

test('priceDisplay never returns NaN: live config, stale v407 brand.js, empty and junk plans',()=>{
  const D=T.priceDisplay(P);assert.equal(D.annual.perMonthText,'$4.92');assert.equal(D.annual.totalText,'$59');assert.equal(D.annual.savePct,30);assert.equal(D.monthly.perMonthText,'$6.99');noNaN(D,'live');
  for(const [label,plans] of [['v407 brand',LEGACY_PLANS],['empty',{}],['undefined',undefined],['junk',{prices:{annual:{amount:'abc'},monthly:{amount:null}}}],['zero',{prices:{annual:{amount:0},monthly:{amount:-1}}}]]){
    const D2=T.priceDisplay(plans);noNaN(D2,label);
    assert.equal(D2.annual.perMonthText,'$4.92',label);assert.equal(D2.annual.totalText,'$59',label);assert.equal(D2.monthly.perMonthText,'$6.99',label);assert.equal(D2.annual.savePct,30,label);
  }
});

test('landing prices are static in the HTML (valid on first paint) and match BRAND.plans / priceDisplay',()=>{
  const D=T.priceDisplay(P);
  assert.equal(P.prices.annual.amount,59);assert.equal(P.prices.monthly.amount,6.99);
  assert.ok(L.includes('id="pro-price">'+D.annual.totalText+'<'),'Pro $59 static');
  assert.ok(L.includes(D.annual.line),'billed-yearly line static');
  assert.ok(L.includes('or '+D.monthly.perMonthText+' monthly'),'monthly option static');
  assert.ok(L.includes('id="pro-save">Save '+D.annual.savePct+'%<'),'badge static');
  assert.ok(!/priceDisplay|pro-amt|\.ptog|innerHTML\s*=\s*[^;]*perMonthText/.test(L),'no client-side price rendering left to go wrong');
  assert.ok(!/NaN/.test(L));
});

test('Free vs Pro copy follows the spec and the limits the app enforces',()=>{
  const free=(L.match(/<ul id="free-list">([\s\S]*?)<\/ul>/)||[])[1]||'',pro=(L.match(/<ul id="pro-list">([\s\S]*?)<\/ul>/)||[])[1]||'';
  const items=s=>[...s.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map(m=>m[1].replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').trim());
  const F=items(free),Pr=items(pro);
  assert.ok(L.includes('id="free-price">$0<'),'Free $0');
  assert.deepEqual(F,[P.free.maxWheelTickers+' active wheels',P.free.maxOpenLeaps+' active LEAP / PMCC',P.free.maxCsvImports+' CSV import','Auto-updating stock prices only','Close-only when over a limit']);
  assert.equal(Pr[0],'Auto-updating option prices','Pro leads with option prices');
  assert.ok(Pr.includes('Unlimited wheels')&&Pr.includes('Unlimited LEAPs & PMCCs')&&Pr.some(s=>/^Full broker imports/.test(s)));
  assert.ok(!F.some(s=>/option prices/i.test(s)&&!/stock/.test(s)),'Free never claims option prices');
  assert.ok(L.includes(T.planCopy().trial),'trial line');
  // the enforcement these lines describe
  const info={tier:'free'};assert.equal(T.liveOptionPrices(info),false);assert.equal(T.canOpenOrRollWheel(info,P.free.maxWheelTickers,P),true);assert.equal(T.canOpenOrRollWheel(info,P.free.maxWheelTickers+1,P),false,'over the limit: close-only');
  assert.equal(T.canOpenWheel(info,['AAPL','KO'],'TSLA',P),false,'a third wheel needs Pro');assert.equal(T.liveOptionPrices({tier:'pro'}),true);
});

test('exactly one discount badge on the page',()=>{
  assert.equal((L.match(/Save \d+%/g)||[]).length,1);assert.equal((L.match(/class="badge"/g)||[]).length,1);
  assert.ok(!/%\s*off|discount/i.test(L.replace(/<!--[\s\S]*?-->/g,'')));
});

test('hero and flow: headline, one-sentence subhead, two CTAs, card showcase, three proof blocks, plans, tools strip, final CTA',()=>{
  const i=s=>L.indexOf(s);
  const hero=(L.match(/<section class="hero"[\s\S]*?<\/section>/)||[''])[0];
  assert.ok(/<h1>[^<]+<\/h1>/.test(hero));
  const sub=(hero.match(/<p class="sub">([\s\S]*?)<\/p>/)||[])[1]||'';
  assert.ok(sub&&(sub.replace(/<[^>]+>/g,'').match(/[.!?](\s|$)/g)||[]).length===1,'one-sentence subhead');
  assert.ok(/rolled|roll/i.test(sub)&&/mark-to-market/i.test(sub)&&/House Money/.test(sub)&&/Net at Risk/.test(sub));
  const ctas=[...hero.matchAll(/<a class="btn[^"]*"[^>]*>/g)].map(m=>m[0]);
  assert.equal(ctas.length,2);assert.ok(/href="\/app\/\?signup=1"/.test(ctas[0])&&/id="start-free"/.test(ctas[0])&&/otCount\('\/start-free'\)/.test(ctas[0]));
  assert.ok(/href="\/demo"/.test(ctas[1])&&/id="try-demo"/.test(ctas[1])&&/otCount\('\/demo'\)/.test(ctas[1]));
  assert.ok(hero.includes('>Start free<')&&hero.includes('>Try live demo<'));
  for(const f of ['img/lp-wheel.webp','img/lp-leap.webp','img/lp-wheel-m.webp','img/lp-leap-m.webp']){assert.ok(hero.includes(f),f);const s=fs.statSync(path.join(A,f)).size;assert.ok(s<45000,f+' '+s);}
  assert.ok(/width="\d+" height="\d+"/.test(hero),'image sizes reserved (no layout shift)');
  assert.equal((L.match(/class="proof-b"/g)||[]).length,3);
  assert.ok(i('id="hero"')<i('id="proof-chain"')&&i('id="proof-chain"')<i('id="proof-house"')&&i('id="proof-house"')<i('id="proof-import"')&&i('id="proof-import"')<i('id="plans"')&&i('id="plans"')<i('id="tools"')&&i('id="tools"')<i('id="final"'));
  assert.ok(/Net P&amp;L \(now\)/.test(L)&&/Chain Captured/.test(L)&&/Avg Cost/.test(L)&&/Breakeven/.test(L)&&/Net at Risk/.test(L)&&/CSV/.test(L)&&/SmartScan/.test(L)&&/PDF/.test(L)&&/screenshot/i.test(L)&&/already saved/i.test(L));
  const tools=(L.match(/<section id="tools"[\s\S]*?<\/section>/)||[''])[0];
  assert.deepEqual([...tools.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['/tools/','/tools/rolled-option-calculator/','/tools/wheel-cost-basis-calculator/']);
  for(const gone of ['id="grokbot"','id="usp-broker"','id="usp-honest"','id="usp-smartscan"','And the rest','img/select-net.png','class="ptog"','Stop typing your trades in','Install app'])assert.ok(!L.includes(gone),gone);
  assert.ok(!/<a[^>]*href="[^"]*\.zip|callout|arrow/i.test(L.slice(i('<body')).replace(/<script[\s\S]*?<\/script>/g,'')),'no callout arrows');
});

test('share tags, X pixel include, analytics and brand hooks are untouched',()=>{
  ['<meta property="og:title" content="OpTrack: Options Wheel Tracker">','<meta property="og:image" content="https://optrack.app/optrack-share.png">','<meta name="twitter:card" content="summary_large_image">','<meta property="og:url" content="https://optrack.app/">',
   '<script src="x-pixel.js" async></script>','<script src="analytics.js" defer></script>','<script src="brand.js"></script>','<script src="entitlement.js"></script>','src="sw-update.js?v=520"','data-brand="name"']
    .forEach(s=>assert.ok(L.includes(s),s));
  assert.ok(!L.includes('tw-riuhw-rktzs'),'no Sign up event on the landing');
});

test('service worker fetches brand.js and entitlement.js network-first so prices never pair a new page with a stale config',()=>{
  const s=fs.readFileSync(path.join(A,'sw.js'),'utf8');
  assert.ok(s.includes(String.raw`if (/\.(?:js|css)$/.test(url.pathname)) {`),'network-first rule for all scripts and styles, including the two pricing scripts');
  const ruleAt=s.indexOf(String.raw`if (/\.(?:js|css)$/.test(url.pathname)) {`),cacheFirstAt=s.indexOf('// Cache first for same-origin static assets.');assert.ok(ruleAt>0&&ruleAt<cacheFirstAt);
});

// ---- browser: '/' and '/?home', live config and a stale cached brand.js ----
function serve(){return new Promise(r=>{const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/landing.html';if(u==='/app/'||u==='/demo')u='/index.html';const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
  s.listen(0,'127.0.0.1',()=>r(s));});}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;

test('rendered pricing on / and /?home: no NaN at 360/390/1280, one badge, no horizontal overflow; stale brand.js and no-JS first paint stay valid',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    for(const route of ['/','/?home'])for(const w of [360,390,1280])for(const mode of ['live','stale-brand','no-js']){
      const c=await b.newContext({viewport:{width:w,height:800},javaScriptEnabled:mode!=='no-js',serviceWorkers:'block'});
      await c.route(BLOCK,r=>r.abort());
      if(mode==='stale-brand')await c.route(/\/brand\.js$/,r=>r.fulfill({status:200,contentType:'text/javascript',body:LEGACY_BRAND}));
      const p=await c.newPage();const errs=[];p.on('pageerror',e=>errs.push(e.message));
      await p.goto(base+route,{waitUntil:'load'});
      const r=await p.evaluate(()=>({txt:document.body.innerText,sw:document.documentElement.scrollWidth,iw:window.innerWidth,
        pro:(document.getElementById('pro-price')||{}).textContent,line:(document.getElementById('pro-line')||{}).textContent,
        badges:document.querySelectorAll('.badge').length,saves:(document.body.innerText.match(/Save \d+%/g)||[]).length,
        url:location.pathname}));
      const k=route+' '+w+' '+mode;
      assert.equal(r.url,'/',k+' stays on the landing');
      assert.ok(!/NaN/.test(r.txt),k+' no NaN');
      assert.equal(r.pro,'$59',k);assert.ok(/^\$4\.92\/mo billed yearly/.test(r.line||''),k+' '+r.line);
      assert.equal(r.badges,1,k);assert.equal(r.saves,1,k);
      assert.ok(r.sw<=r.iw,k+' horizontal overflow '+r.sw+'>'+r.iw);
      assert.deepEqual(errs,[],k);
      await c.close();
    }
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
