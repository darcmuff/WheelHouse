// landing-v487.test.js — Grok Bot tile signs up first (?next=bot), never sends logged-out visitors to x.ai;
// GoatCounter events are guarded; grid copy drops "tax prep" / "trim targets"; x-pixel.js is unchanged.
const test=require('node:test');const assert=require('node:assert/strict');
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const{chromium}=require('playwright');
const A=path.join(__dirname,'..','app');
const L=fs.readFileSync(path.join(A,'landing.html'),'utf8');
const S=fs.readFileSync(path.join(A,'start.html'),'utf8');
const IDX=fs.readFileSync(path.join(A,'index.html'),'utf8');
const APP=fs.readFileSync(path.join(A,'app.js'),'utf8');
const PIXEL=fs.readFileSync(path.join(A,'x-pixel.js'));

test('x-pixel.js is unchanged: base riuhw, Sign up tw-riuhw-rktzs, known sha256',()=>{
  const src=PIXEL.toString('utf8');
  assert.match(src,/var PIXEL_ID = 'riuhw';/);
  assert.match(src,/var SIGNUP_EVENT = 'tw-riuhw-rktzs';/);
  assert.doesNotMatch(src,/152urb/);
  assert.equal(crypto.createHash('sha256').update(PIXEL).digest('hex'),
    '441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed');
});

test('landing Bot tile goes to sign-up with next=bot, cue, no x.ai; start.html uses the same route',()=>{
  const caps=L.slice(L.indexOf('id="caps"'),L.indexOf('</section>',L.indexOf('id="caps"')));
  assert.match(caps,/id="bot-cta-tile"/);
  assert.match(caps,/href="\/app\/\?signup=1&amp;next=bot"/);
  assert.match(caps,/otCount\('\/bot-cta-tile'\)/);
  assert.match(caps,/Set up free →/);
  assert.doesNotMatch(caps,/x\.ai/);
  assert.doesNotMatch(L,/x\.ai/);
  assert.match(S,/id="bot-cta-start"/);
  assert.match(S,/href="\/app\/\?signup=1&amp;next=bot"/);
  assert.match(S,/otCount\('\/bot-cta-start'\)/);
  assert.doesNotMatch(S,/x\.ai/);
  // headline and above-the-fold CTAs unchanged
  assert.match(L,/See the P&amp;L your broker hides\./);
  const hero=L.slice(L.indexOf('id="hero"'),L.indexOf('id="proof"'));
  assert.doesNotMatch(hero,/bot-cta-tile|Set up free/);
});

test('grid copy: new What if? and Portfolio lines; tax prep and trim targets are gone',()=>{
  const caps=L.slice(L.indexOf('id="caps"'),L.indexOf('</section>',L.indexOf('id="caps"')));
  const plain=caps.replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/&amp;/g,'&');
  assert.match(plain,/Model selling a call against your LEAP and see your new net cost and breakeven before you place the trade\./);
  assert.doesNotMatch(plain,/stock price moves|Net at Risk shift/);
  assert.match(plain,/Track realised income by month, win rate, and closed-cycle history—ready to review or export anytime\./);
  assert.doesNotMatch(plain,/tax prep/i);
  assert.doesNotMatch(plain,/trim targets/i);
  assert.doesNotMatch(L,/tax prep/i);
  assert.doesNotMatch(S,/tax prep/i);
});

test('app boot stores next=bot and opens Settings on About OpTrack Bot after sign-in (or after onboarding)',()=>{
  assert.ok(IDX.includes('next=bot'),'boot IIFE captures next=bot');
  assert.match(IDX,/sessionStorage\.setItem\('ot-next','bot'\)/);
  assert.match(APP,/function _maybeOpenBotSetup/);
  assert.match(APP,/sessionStorage\.getItem\('ot-next'\)!=='bot'/);
  assert.match(APP,/getElementById\('settings-optrack-bot'\)/);
  assert.match(APP,/onboardSkip\(\)\{[^}]*_maybeOpenBotSetup/);
  assert.match(APP,/otTrack\('\/bot-cta-app'\)/);
});

test('GoatCounter Bot CTA helpers are guarded (try/catch; otTrack / goatcounter checks)',()=>{
  assert.match(L,/function otCount\(p\)\{try\{if\(window\.otTrack\)window\.otTrack\(p\);\}catch\(e\)\{\}\}/);
  assert.match(S,/function otCount\(p\)\{try\{if\(window\.otTrack\)window\.otTrack\(p\);\}catch\(e\)\{\}\}/);
  const analytics=fs.readFileSync(path.join(A,'analytics.js'),'utf8');
  assert.match(analytics,/var gc=window\.goatcounter;/);
  assert.match(analytics,/if\(gc&&typeof gc\.count==='function'\)/);
  assert.match(APP,/try\{if\(typeof otTrack==='function'\)otTrack\('\/bot-cta-app'\);\}catch\(e\)\{\}/);
});

function serve(){return new Promise(r=>{const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/')u='/landing.html';if(u==='/start'||u==='/start.html')u='/start.html';if(u==='/demo'||u==='/app'||u==='/app/')u='/index.html';const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
  s.listen(0,'127.0.0.1',()=>r(s));});}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;

test('browser: Bot tile at 1280 links to sign-up+next=bot, no x.ai, grid 3×2, no overflow',async()=>{
  const srv=await serve();const base='http://127.0.0.1:'+srv.address().port;const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    const c=await b.newContext({viewport:{width:1280,height:1100},serviceWorkers:'block'});await c.route(BLOCK,r=>r.abort());const p=await c.newPage();
    await p.goto(base+'/?home',{waitUntil:'load'});await p.evaluate(()=>document.fonts.ready);
    const r=await p.evaluate(()=>{
      const a=document.getElementById('bot-cta-tile');
      const href=a?a.getAttribute('href'):null;
      const cue=a&&[...a.querySelectorAll('.cap-go')].map(x=>x.textContent).join('');
      const xi=[...document.querySelectorAll('a[href]')].some(x=>(x.getAttribute('href')||'').includes('x.ai'));
      const caps=[...document.querySelectorAll('#caps .cap')].map(x=>{const b=x.getBoundingClientRect();return[Math.round(b.left),Math.round(b.top)];});
      const h1=(document.querySelector('.hero h1')||{}).textContent||'';
      return{href,cue,xi,caps:caps.length,cols:new Set((caps||[]).map(x=>x[0])).size,
        ov:document.documentElement.scrollWidth-innerWidth,nan:/NaN/.test(document.body.innerText),h1};
    });
    assert.equal(r.href,'/app/?signup=1&next=bot');
    assert.equal(r.cue,'Set up free →');
    assert.equal(r.xi,false);
    assert.equal(r.caps,6);
    assert.equal(r.cols,3);
    assert.equal(r.ov,0);
    assert.equal(r.nan,false);
    assert.match(r.h1,/See the P&L your broker hides/);
    await c.close();
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
