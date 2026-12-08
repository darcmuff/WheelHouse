// leaptranches.test.js — LEAP Tranches: per-fill breakdown (display only, v472) shown as a floating overlay opened from
// the Trade ▾ menu (desktop) or the ⋯ menu (phone) since v474. No in-flow row: card body is exactly v471.
// Buys: FIFO-allocated open qty, unrealised = (mark - fill) * open qty * 100 - fees pro-rated to the open share.
// Sells: realised = the weighted-average trim P&L the campaign ledger books for that sell. Campaign figures unchanged.
const test=require('node:test');const assert=require('node:assert');
const{extractFn}=require('./extract');
const names=['leapLot','leapLotsFrom','leapRunLots','leapTrancheRows','fmtMoney','fmt2','esc','_fdShort','leapTranchesPanelHtml','leapTranchesItemHtml','leapHeaderRightHtml'];
const F=new Function(names.map(extractFn).join('\n')+'\nreturn {'+names.join(',')+'};')();

const leap=(o={})=>Object.assign({id:'L1',underlying:'AAPL',type:'C',side:'long',strike:150,expiry:'2028-01-21',status:'open',mark:25,qty:0,entryPrice:0,fees:0},o);
const buy=(date,qty,price,fee)=>({type:'buy',date,qty,price,fee});
const sell=(date,qty,price,fee)=>({type:'sell',date,qty,price,fee});

test('buy-only: one row per buy, mark-based P&L net of fees, chronological',()=>{
  const T=F.leapTrancheRows(leap({lots:[buy('2026-03-01',1,22,0.65),buy('2026-01-02',2,20,1.30)]}));
  assert.strictEqual(T.count,2);
  assert.deepStrictEqual(T.rows.map(r=>r.date),['2026-01-02','2026-03-01']);
  assert.strictEqual(T.rows[0].openQty,2);
  assert.strictEqual(T.rows[0].pnl,(25-20)*2*100-1.30);   // 998.70
  assert.strictEqual(T.rows[1].pnl,Math.round(((25-22)*100-0.65)*100)/100); // 299.35
  assert.ok(T.rows.every(r=>r.pnlKind==='unrealised'));
});

test('buy + partial trim: sell realised matches the weighted-average ledger, FIFO consumes the oldest buy',()=>{
  const L=leap({mark:30,lots:[buy('2026-01-02',2,20,0),buy('2026-02-01',2,30,0),sell('2026-03-01',3,35,1)]});
  const T=F.leapTrancheRows(L);
  const run=F.leapRunLots(F.leapLotsFrom(L));
  const s=T.rows[2];
  assert.strictEqual(s.type,'sell');assert.strictEqual(s.pnlKind,'realised');
  // avg 25/sh; proceeds 3*35*100-1=10499; cost 3*25*100=7500 -> 2999
  assert.strictEqual(s.pnl,2999);
  assert.strictEqual(s.pnl,run.trimRealised,'same figure the campaign books');
  assert.strictEqual(T.rows[0].openQty,0);assert.strictEqual(T.rows[0].pnlKind,'sold');assert.strictEqual(T.rows[0].pnl,null);
  assert.strictEqual(T.rows[1].openQty,1,'FIFO: 1 of the second buy still open');
  assert.strictEqual(T.rows[1].pnl,0,'(30-30)*1*100 - 0');
});

test('fees are pro-rated to the open share of a partly trimmed tranche',()=>{
  const T=F.leapTrancheRows(leap({mark:26,lots:[buy('2026-01-02',4,20,2.60),sell('2026-02-01',1,24,0.65)]}));
  assert.strictEqual(T.rows[0].openQty,3);
  assert.strictEqual(T.rows[0].pnl,Math.round(((26-20)*3*100-2.60*3/4)*100)/100); // 1798.05
  // sell: avg = (8000+2.60)/400 = 20.0065; proceeds 2400-0.65=2399.35; cost 2000.65 -> 398.70
  assert.strictEqual(T.rows[1].pnl,398.7);
});

test('full close: every buy is Sold, sells carry realised and sum to the ledger trim P&L',()=>{
  const L=leap({status:'closed',mark:null,lots:[buy('2026-01-02',2,20,1.30),sell('2026-02-01',1,30,0.65),sell('2026-03-01',1,10,0.65)]});
  const T=F.leapTrancheRows(L);
  assert.strictEqual(T.open,false);
  assert.ok(T.rows.filter(r=>r.type==='buy').every(r=>r.pnlKind==='sold'&&r.pnl==null));
  const sum=Math.round(T.rows.filter(r=>r.type==='sell').reduce((a,r)=>a+r.pnl,0)*100)/100;
  assert.strictEqual(sum,F.leapRunLots(F.leapLotsFrom(L)).trimRealised);
  assert.strictEqual(T.rows[1].pnl,Math.round((2999.35-2000.65)*100)/100);
});

test('legacy single-lot LEAP (no lots array) shows one buy tranche',()=>{
  const T=F.leapTrancheRows(leap({qty:5,entryPrice:20,fees:6.5,entryDate:'2026-01-02',mark:25}));
  assert.strictEqual(T.count,1);
  assert.strictEqual(T.rows[0].pnl,2493.5);
});

test('mark missing -> P&L null for open buys and rendered as an em dash',()=>{
  const L=leap({mark:null,lots:[buy('2026-01-02',2,20,0)]});
  const T=F.leapTrancheRows(L);
  assert.strictEqual(T.rows[0].pnl,null);assert.strictEqual(T.rows[0].pnlKind,'unrealised');
  const h=F.leapTranchesPanelHtml(L);
  const tr=h.match(/<tbody><tr>([\s\S]*?)<\/tr>/);assert.ok(tr);
  const tds=[...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m=>m[1]);
  assert.strictEqual(tds.length,5);assert.strictEqual(tds[4],'—');
});

const L4=()=>leap({lots:[buy('2026-01-02',2,20,0),buy('2026-02-01',1,22,0),sell('2026-03-01',1,30,0.65),buy('2026-04-01',1,24,0)]});

test('overlay panel: hidden by default, dialog semantics, tight table, reworded muted note',()=>{
  const h=F.leapTranchesPanelHtml(L4());
  assert.match(h,/^<div class="lc-tr-p" id="lc-tr-L1" role="dialog" aria-label="Tranches \(4\)" tabindex="-1" hidden/);
  assert.match(h,/<table class="lc-tr-t">/);
  for(const c of ['Date','Action','Fill','Fees','P&amp;L'])assert.ok(h.includes(`<th scope="col">${c}</th>`),c);
  assert.strictEqual((h.match(/<tr>/g)||[]).length,5,'header + 4 fills');
  assert.match(h,/Buy 2/);assert.match(h,/Sell 1/);
  assert.match(h,/<p class="lc-tr-note">Per-fill breakdown only\. The campaign's Net P&amp;L, Net at Risk and recovered figures use weighted-average cost and are the figures of record\.<\/p>/);
  assert.doesNotMatch(h,/Cash Back| above /);
  assert.strictEqual(F.leapTranchesPanelHtml(leap({qty:0,lots:[]})),'','no fills, no panel');
});

test('menu item: in the Trade ▾ menu (desktop) and the ⋯ menu (phone), with popup aria wiring',()=>{
  const h=F.leapHeaderRightHtml(L4(),true,true,'G1',3);
  const trade=h.match(/<div class="lc-trade-menu">([\s\S]*?)<\/div><\/details>/);assert.ok(trade,'Trade menu');
  const more=h.match(/<div class="card-more-menu">([\s\S]*?)<\/div><\/details>/);assert.ok(more,'⋯ menu');
  for(const m of [trade[1],more[1]]){
    assert.match(m,/<button type="button" class="card-more-item lc-tr-item" aria-haspopup="dialog" aria-expanded="false" aria-controls="lc-tr-L1" onclick="event\.stopPropagation\(\);leapTranchesOpenFrom\('L1',this\)">Tranches \(4\)<\/button>/);
  }
  // no new header element outside the menus
  const outside=h.replace(trade[0],'').replace(more[0],'');
  assert.doesNotMatch(outside,/Tranches/);
  // minimised card: no item (the overlay needs the expanded card)
  assert.doesNotMatch(F.leapHeaderRightHtml(L4(),true,false,'G1',3),/Tranches/);
});

test('v475: desktop cards with fills but no Trade ▾ (closed LEAP) get a small Trade ▾ holding only Tranches (n)',()=>{
  const closed=leap({status:'closed',mark:null,lots:[buy('2026-01-02',2,20,1.3),sell('2026-02-01',2,30,1.3)]});
  const h=F.leapHeaderRightHtml(closed,false,true,'G1',0);
  const trade=h.match(/<details class="lc-trade"[^>]*><summary class="btn btn-ghost btn-sm lc-trade-sum">Trade ▾<\/summary><div class="lc-trade-menu">([\s\S]*?)<\/div><\/details>/);
  assert.ok(trade,'Trade ▾ rendered for the closed LEAP');
  const items=[...trade[1].matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(m=>m[1]);
  assert.deepStrictEqual(items,['Tranches (2)'],'only Tranches in it');
  assert.match(trade[1],/class="card-more-item lc-tr-item"[^>]*aria-controls="lc-tr-L1"[^>]*leapTranchesOpenFrom\('L1',this\)/);
  const lacts=h.match(/<span class="lc-lacts">([\s\S]*?)<\/span>/)[1];
  assert.ok(lacts.startsWith('<details class="lc-trade"'),'sits where the Trade ▾ normally sits, before Edit');
  assert.match(h,/<div class="card-more-menu">[\s\S]*Tranches \(2\)/,'⋯ still has it on phone');
  // no fills -> no Trade ▾; minimised -> no Trade ▾
  assert.doesNotMatch(F.leapHeaderRightHtml(leap({status:'closed',qty:0,lots:[]}),false,true,'G1',0),/lc-trade|Tranches/);
  assert.doesNotMatch(F.leapHeaderRightHtml(closed,false,false,'G1',0),/lc-trade|Tranches/);
  // open + sellable keeps the normal Trade ▾ (Buy more, Sell some, Tranches) — unchanged
  const o=F.leapHeaderRightHtml(L4(),true,true,'G1',3).match(/<div class="lc-trade-menu">([\s\S]*?)<\/div><\/details>/)[1];
  assert.deepStrictEqual([...o.matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map(m=>m[1]),['Buy more','Sell some','Tranches (4)']);
});

test('card body is exactly v471: no in-flow Tranches row; panel is a direct overlay child of the card',()=>{
  const{appJs,appCss}=require('./appsrc');const js=appJs(),css=appCss();
  const i=js.indexOf('function renderLeapCard(');const body=js.slice(i,js.indexOf('\nfunction ',i+10));
  assert.match(body,/<div class="lc-body">\$\{ended\?`\$\{leapClosedFactsHtml\(l,C,shorts\)\}\$\{leapLotsHealthHtml\(l,'lc-health'\)\}`:`\$\{leapFactsHtml\(C,pq\?leapToStrikeTileHtml\(\(\+\(\(quotes\[l\.underlying\]\|\|\{\}\)\.price\)>0\?quotes\[l\.underlying\]\.price:spot\),l\.strike\):''\)\}\n  \$\{leapRecoverHtml\(C,open\?\{id:l\.id\}:null\)\}\n  \$\{leapBreakHtml\(l,spot\)\}`\}\n/,'v471 body order for open cards (v500: closed/expired cards use the closed strip)');
  assert.doesNotMatch(body,/leapTranchesHtml|class="lc-tr"/);
  assert.match(body,/\$\{title\}\$\{leapExp\?leapTranchesPanelHtml\(l,\{C,shorts\}\):''\}\$\{body\}/,'panel sits between header and body, out of flow');
  assert.match(css,/\.leap-card\.lcw>\.lc-tr-p\{position:absolute;/,"beats .lcw>*:not(...){position:relative}");
  assert.doesNotMatch(css,/\.lcw \.lc-tr\{|\.lc-tr-btn/,'old in-flow row styles gone');
  for(const n of ['leapTranchesOpenFrom','leapTranchesClose'])assert.match(js,new RegExp(`window\\.${n}\\s*=\\s*${n}`),`${n} on window for inline handlers`);
});

// Browser: the overlay floats (metric box offsetTop unchanged), closes on Escape, outside click and selecting again.
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'../app');
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.woff2':'font/woff2'};
function serve(){return new Promise(res=>{const s=http.createServer((q,r)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(['/demo','/app','/app/','/'].includes(u))u='/index.html';const fp=path.normalize(path.join(ROOT,u));if(!fp.startsWith(ROOT)){r.writeHead(403);r.end();return;}fs.readFile(fp,(e,d)=>{if(e){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':MIME[path.extname(fp)]||'application/octet-stream'});r.end(d);});});s.listen(0,'127.0.0.1',()=>res(s));});}

test('v471 geometry (0px) at 390/1024/1280; overlay floats over the metric box, closes on Escape, outside click and re-select (Trade ▾ desktop, ⋯ phone)',async()=>{
  const{chromium}=require('playwright');
  const server=await serve();const base=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    const V471={390:{hdr:53.4,facts:103.3},1024:{hdr:57.1,facts:99.2},1280:{hdr:57.1,facts:99.2}}; // MSFT demo card, measured on v471 (de1202c)
    for(const w of [1280,1024,390]){
      const phone=w<700;
      const ctx=await browser.newContext({viewport:{width:w,height:1000},isMobile:phone,hasTouch:phone,deviceScaleFactor:1});
      await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/,r=>r.abort()); // never fire the X pixel from tests
      const page=await ctx.newPage();
      await page.goto(`${base}/demo`,{waitUntil:'networkidle'});
      await page.waitForFunction(()=>window._db&&window._db.opts&&window._db.opts.length,null,{timeout:20000});
      await page.evaluate(()=>switchView('options'));
      await page.waitForSelector('.leap-card.lc[data-ticker="MSFT"] .lc-facts');
      await page.evaluate(()=>document.fonts&&document.fonts.ready);
      const g=await page.evaluate(()=>{const c=document.querySelector('.leap-card.lc[data-ticker="MSFT"]'),cr=c.getBoundingClientRect();return{hdr:+c.querySelector('.lc-h').getBoundingClientRect().height.toFixed(1),facts:+(c.querySelector('.lc-facts').getBoundingClientRect().top-cr.top).toFixed(1)};});
      assert.deepStrictEqual(g,V471[w],`@${w} header height and metric box position identical to v471 (0px delta)`);
      await page.evaluate(()=>{const db=window._db;const l=db.opts.find(o=>o.underlying==='MSFT'&&o.side==='long');const d=n=>new Date(Date.now()+n*864e5).toISOString().slice(0,10);
        Object.assign(l,{qty:3,status:'open',lots:[{type:'buy',date:d(-200),qty:2,price:96,fee:1.3},{type:'buy',date:d(-150),qty:1,price:104,fee:.65},{type:'sell',date:d(-45),qty:1,price:155,fee:.65},{type:'buy',date:d(-20),qty:1,price:112,fee:.65}]});
        switchView('positions');switchView('options');});
      await page.waitForSelector('.leap-card.lc[data-ticker="MSFT"] .lc-facts');
      const sel='.leap-card.lc[data-ticker="MSFT"]';
      const st=()=>page.evaluate(s=>{const c=document.querySelector(s),p=c.querySelector('.lc-tr-p'),f=c.querySelector('.lc-facts');const pr=p.getBoundingClientRect(),cr=c.getBoundingClientRect();
        return{hidden:p.hidden,pos:getComputedStyle(p).position,z:+getComputedStyle(p).zIndex||0,factsTop:f.offsetTop,inFlow:!!c.querySelector('.lc-body .lc-tr,.lc-body .lc-tr-p'),
          inCard:p.hidden||(pr.left>=cr.left-0.5&&pr.right<=cr.right+0.5&&pr.right<=innerWidth),overFacts:!p.hidden&&pr.bottom>f.getBoundingClientRect().top,
          exp:[...c.querySelectorAll('.lc-tr-item')].map(b=>b.getAttribute('aria-expanded')),focusIn:p.contains(document.activeElement)};},sel);
      const s0=await st();
      assert.strictEqual(s0.hidden,true,`@${w} hidden by default`);assert.strictEqual(s0.inFlow,false,`@${w} no in-flow row`);
      const open=async()=>{
        if(phone){await page.click(`${sel} .card-more-sum`);await page.click(`${sel} .card-more-menu .lc-tr-item`);}
        else{await page.click(`${sel} .lc-trade-sum`);await page.click(`${sel} .lc-trade-menu .lc-tr-item`);}
      };
      await open();
      const s1=await st();
      assert.strictEqual(s1.hidden,false,`@${w} opens`);
      assert.ok(['absolute','fixed'].includes(s1.pos),`@${w} positioned overlay (${s1.pos})`);
      assert.ok(s1.z>=10,`@${w} above card content (z ${s1.z})`);
      assert.strictEqual(s1.factsTop,s0.factsTop,`@${w} metric box not pushed`);
      assert.ok(s1.overFacts,`@${w} overlays the metric box`);
      assert.ok(s1.inCard,`@${w} inside card and viewport`);
      assert.ok(s1.exp.every(v=>v==='true'),`@${w} aria-expanded true`);
      assert.ok(s1.focusIn,`@${w} focus moves into the panel`);
      await page.keyboard.press('Escape');
      assert.strictEqual((await st()).hidden,true,`@${w} Escape closes`);
      await open();assert.strictEqual((await st()).hidden,false);
      await page.mouse.click(w-2,600); // page gutter, outside the panel
      const s2=await st();assert.strictEqual(s2.hidden,true,`@${w} outside click closes`);assert.ok(s2.exp.every(v=>v==='false'));
      await open();assert.strictEqual((await st()).hidden,false);
      await open();assert.strictEqual((await st()).hidden,true,`@${w} selecting again closes`);
      await ctx.close();
    }
  }finally{await browser.close();await new Promise(r=>server.close(r));}
});

test('v475: closed LEAP at 1280 — Trade ▾ opens the Tranches overlay; header and metric box geometry unchanged by it',async()=>{
  const{chromium}=require('playwright');
  const server=await serve();const base=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    for(const w of [1280,1024]){
      const ctx=await browser.newContext({viewport:{width:w,height:1000},deviceScaleFactor:1});
      await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/,r=>r.abort());
      const page=await ctx.newPage();
      await page.goto(`${base}/demo`,{waitUntil:'networkidle'});
      await page.evaluate(()=>{switchView('options');toggleShowClosedLeaps(true);});
      const sel='.leap-card.lc[data-ticker="TSLA"]';
      await page.waitForSelector(`${sel} .lc-facts`);
      await page.evaluate(()=>document.fonts&&document.fonts.ready);
      const m=()=>page.evaluate(s=>{const c=document.querySelector(s),cr=c.getBoundingClientRect(),h=c.querySelector('.lc-h'),t=c.querySelector('.lc-trade');const tr=t?t.getBoundingClientRect():null;
        const acts=[...c.querySelectorAll('.lc-acts-cluster')].find(e=>e.getBoundingClientRect().width>1);const ar=acts.getBoundingClientRect();
        return{hdr:+h.getBoundingClientRect().height.toFixed(1),facts:c.querySelector('.lc-facts').offsetTop,trade:!!(tr&&tr.width>0),inBounds:ar.right<=cr.right+0.5&&ar.left>=cr.left-0.5,
          hidden:c.querySelector('.lc-tr-p').hidden,wheelHdr:+(document.querySelector('.wc .rot-header')||h).getBoundingClientRect().height.toFixed(1)};},sel);
      const a=await m();
      assert.ok(a.trade,`@${w} Trade ▾ visible on the closed LEAP`);
      assert.strictEqual(a.hdr,57.1,`@${w} header height = v471 / Wheel (57.1px)`);
      assert.ok(a.inBounds,`@${w} actions inside the card`);
      assert.strictEqual(a.hidden,true);
      await page.click(`${sel} .lc-trade-sum`);
      const items=await page.$$eval(`${sel} .lc-trade-menu .card-more-item`,b=>b.map(x=>x.textContent));
      assert.deepStrictEqual(items,['Tranches (2)']);
      await page.click(`${sel} .lc-trade-menu .lc-tr-item`);
      const b=await m();
      assert.strictEqual(b.hidden,false,`@${w} overlay opens`);assert.strictEqual(b.facts,a.facts,`@${w} metric box not pushed`);
      await page.keyboard.press('Escape');assert.strictEqual((await m()).hidden,true);
      await ctx.close();
    }
  }finally{await browser.close();await new Promise(r=>server.close(r));}
});
