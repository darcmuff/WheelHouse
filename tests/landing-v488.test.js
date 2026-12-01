const test=require('node:test');const assert=require('node:assert');
const fs=require('fs'),path=require('path'),crypto=require('crypto'),http=require('http');
const A=path.join(__dirname,'..','app');
const L=fs.readFileSync(path.join(A,'landing.html'),'utf8');
const S=fs.readFileSync(path.join(A,'start.html'),'utf8');
const APPJS=fs.readFileSync(path.join(A,'app.js'),'utf8');
const IDX=fs.readFileSync(path.join(A,'index.html'),'utf8');
const PIXEL=fs.readFileSync(path.join(A,'x-pixel.js'));
const PIXEL_SHA='441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed';

function hrefOf(html,id){
  const m=html.match(new RegExp('<a[^>]*\\sid="'+id+'"[^>]*>'));
  assert.ok(m,id+' missing');
  const h=m[0].match(/\bhref="([^"]+)"/);
  assert.ok(h,id+' href missing');
  return h[1].replace(/&amp;/g,'&');
}
function labelOf(html,id){
  const m=html.match(new RegExp('<a[^>]*\\sid="'+id+'"[^>]*>([^<]*)</a>'));
  assert.ok(m,id+' label missing');
  return m[1].trim();
}
function freshSignupBlock(){
  const i=APPJS.indexOf('// New sign-up: show the first-ticker');
  assert.ok(i>=0,'fresh signup comment missing');
  const load=APPJS.indexOf("loadEntitlement(user.uid).then",i);
  const end=APPJS.indexOf('migrateLegacy()',load);
  assert.ok(load>i&&end>load,'fresh loadEntitlement missing');
  return APPJS.slice(load,end);
}

test('x-pixel.js is byte-identical: pixel riuhw, Sign up tw-riuhw-rktzs',()=>{
  assert.strictEqual(crypto.createHash('sha256').update(PIXEL).digest('hex'),PIXEL_SHA);
  const s=PIXEL.toString('utf8');
  assert.ok(s.includes("var PIXEL_ID = 'riuhw'"));
  assert.ok(s.includes('tw-riuhw-rktzs'));
  assert.ok(!s.includes('tw-riuhw-152urb'));
});

test('logged-out Pro CTAs on / and /start.html go to cardless sign-up, copy matches the no-card trial line',()=>{
  assert.strictEqual(hrefOf(L,'go-pro'),'/app/?signup=1');
  assert.strictEqual(labelOf(L,'go-pro'),'Start 14-day Pro trial');
  assert.ok(L.includes('Try Pro free for 14 days · No credit card required.'));
  assert.ok(!L.includes('checkout='),'landing must not pass a checkout param');
  assert.strictEqual(hrefOf(S,'go-pro'),'/app/?signup=1');
  assert.strictEqual(labelOf(S,'go-pro'),'Start 14-day Pro trial');
  assert.ok(S.includes('Start 14-day Pro trial'));
  assert.ok(!S.includes('checkout='),'start.html must not pass a checkout param');
  assert.ok(!S.includes('id="go-pro-month"')&&!/go Pro monthly/i.test(S));
  // Every Pro-priced button on those pages uses the trial label and cardless href
  const footer=S.match(/<div class="join end">([\s\S]*?)<\/div>/);
  assert.ok(footer);
  assert.ok(footer[1].includes('Start 14-day Pro trial'));
  assert.ok(footer[1].includes('href="/app/?signup=1"'));
  assert.ok(!footer[1].includes('checkout='));
  assert.strictEqual((L.match(/Save 30%/g)||[]).length,1);
});

test('in-app upgrade still calls startCheckout; stale ot-checkout is cleared for a brand-new signup only',()=>{
  assert.ok(APPJS.includes('function upgGo(){return startCheckout(_upgInterval);}'));
  assert.ok(IDX.includes('onclick="upgGo()"')&&IDX.includes('Upgrade to Pro'));
  const fresh=freshSignupBlock();
  assert.ok(fresh.includes("sessionStorage.removeItem('ot-checkout')"),'fresh signup must drop a stale ot-checkout');
  assert.ok(!fresh.includes('startCheckout'),'fresh signup must not auto-open Stripe Checkout');
  // Returning / already-signed-in users with ot-checkout still go to Stripe
  assert.ok(APPJS.includes("const cp=sessionStorage.getItem('ot-checkout');if(cp){sessionStorage.removeItem('ot-checkout');if(!isPaidPro(_ent))startCheckout(cp)"));
  // Boot still records checkout= for logged-in upgrade links
  assert.ok(IDX.includes("sessionStorage.setItem('ot-checkout',c[1])"));
});

test('sw cache is optrack-v488; heading and pixel paths untouched',()=>{
  const sw=fs.readFileSync(path.join(A,'sw.js'),'utf8');
  assert.match(sw,/optrack-v488/);
  assert.ok(L.includes('See the P&amp;L your broker hides.')||L.includes('See the P&L your broker hides.'));
});

async function serve(){
  const M={'.html':'text/html; charset=utf-8','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.woff2':'font/woff2','.json':'application/json','.ico':'image/x-icon','.css':'text/css'};
  return new Promise(r=>{const s=http.createServer((q,res)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(u==='/'||u==='')u='/landing.html';
    const fp=path.join(A,u);
    if(!fp.startsWith(A)){res.writeHead(403);return res.end();}
    fs.readFile(fp,(e,d)=>{if(e){res.writeHead(404);return res.end();}res.writeHead(200,{'Content-Type':M[path.extname(fp)]||'application/octet-stream'});res.end(d);});});
    s.listen(0,'127.0.0.1',()=>r(s));});
}
const BLOCK=/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct|gc\.zgo\.at/;

test('browser: pricing at 1280 and 390 shows the trial CTA, no checkout param, no $NaN',async()=>{
  const {chromium}=require('playwright');
  const srv=await serve();
  const base='http://127.0.0.1:'+srv.address().port;
  const b=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    for(const width of [1280,390]){
      const c=await b.newContext({viewport:{width,height:900},serviceWorkers:'block'});
      await c.route(BLOCK,r=>r.abort());
      const p=await c.newPage();
      await p.goto(base+'/?home',{waitUntil:'load'});
      await p.evaluate(()=>document.fonts.ready);
      const r=await p.evaluate(()=>{
        const a=document.getElementById('go-pro');
        return{
          href:a&&a.getAttribute('href'),
          text:a&&a.textContent.trim(),
          nan:/\$NaN|\bNaN\b/.test(document.body.innerText),
          save:(document.body.innerText.match(/Save 30%/g)||[]).length,
          ov:document.documentElement.scrollWidth-innerWidth
        };
      });
      assert.strictEqual(r.href,'/app/?signup=1',width+' href');
      assert.strictEqual(r.text,'Start 14-day Pro trial',width+' copy');
      assert.equal(r.nan,false,width+' $NaN');
      assert.equal(r.save,1,width+' single Save 30% badge');
      assert.ok(r.ov<=1,width+' overflow '+r.ov);
      await c.close();
    }
  }finally{await b.close();srv.closeAllConnections&&srv.closeAllConnections();await new Promise(r=>srv.close(r));}
});
