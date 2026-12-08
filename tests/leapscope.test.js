// leapscope.test.js — v479 LEAP/Wheel parity (Marc t1274u).
// LEAP header: no Net P&L (now)/Realised pill on an expanded card; strike distance on the right beside Trade ▾/Close/Edit,
// from the Wheel's own spot-denominator helper, "±X.X% to strike", never tinted (long options: OTM and ITM both neutral).
// LEAP metric bar: Avg Cost | Mark | Net P&L (now) | Breakeven | Net at Risk; slot 3 = the old pill's netPnlNow (600 weight),
// muted sub-line "±$U unrealised · ±P%" (+ " · -$R realised" only when campaign realised is negative); "—" when unpriced.
// Wheel: softer dotted Roll underline (solid on hover); unrolled legs show no cue and no separator.
const test=require('node:test');const assert=require('node:assert');
const{extractFn}=require('./extract');const{appJs,appCss}=require('./appsrc');
const JS=appJs(),CSS=appCss(),C0=CSS.replace(/\s+/g,'');
const F=new Function(['fmtMoney','esc','toStrike','wheelMoneyness','leapToStrike','leapToStrikeHtml','leapFactsHtml'].map(extractFn).join('\n')+
  '\nreturn{toStrike,wheelMoneyness,leapToStrike,leapToStrikeHtml,leapFactsHtml};')();
const body=name=>{const i=JS.indexOf('function '+name+'(');return JS.slice(i,JS.indexOf('\nfunction ',i+10));};

test('LEAP "to strike": long call/put, OTM and ITM, same spot-denominator helper as Wheel, no tint',()=>{
  const C=[
    ['OTM call',136.36,150,'C','+10.0% to strike',false],
    ['ITM call',165,150,'C','-9.1% to strike',true],
    ['OTM put',165,150,'P','-9.1% to strike',false],
    ['ITM put',136.36,150,'P','+10.0% to strike',true],
  ];
  for(const[name,spot,k,type,text,itm]of C){
    const m=F.leapToStrike(spot,k,type);
    assert.strictEqual(m.text,text,name);
    assert.strictEqual(m.itm,itm,name);
    assert.strictEqual(m.cls,'',name+': never tinted');
    assert.strictEqual(m.text,F.wheelMoneyness(spot,k,type).text,name+': same text as the Wheel header');
    assert.strictEqual(m.text,F.toStrike(spot,k).text.split(' · ')[0]+' to strike',name+': same helper as To strike');
    const h=F.leapToStrikeHtml(spot,k,type);
    assert.strictEqual(h,`<span class="lc-ts">${text}</span>`,name+': neutral markup');
    assert.doesNotMatch(h,/rot-ts-itm|amber|--ts-itm|var\(--green\)|var\(--red\)/);
  }
  assert.strictEqual(F.leapToStrike(null,150,'C'),null);assert.strictEqual(F.leapToStrikeHtml(null,150,'C'),'');
  // AAPL demo: 2× $200C, spot 238.20 → (200 − 238.20) / 238.20 = −16.0% (was strike-denominated "19.1% ITM")
  assert.strictEqual(F.leapToStrike(238.2,200,'C').text,'-16.0% to strike');
  assert.match(body('leapToStrike'),/wheelMoneyness\(/);
  // header wiring: spot html no longer carries OTM/ITM; the readout sits first in the right group, beside the actions
  assert.doesNotMatch(body('leapSpotHtml'),/strikeMoneyness|lc-spot-vs/);
  assert.match(body('leapHeaderRightHtml'),/return`<span class="lc-h-right">\$\{badge\}\$\{tsH\|\|''\}\$\{acts\}\$\{more\}<\/span>`/);
  assert.match(body('renderLeapCard'),/const tsH=open&&!phone\?leapToStrikeHtml\(\(quotes\[l\.underlying\]\|\|\{\}\)\.price,l\.strike,'C'\):'';/);
  const fit=body('leapFitHeader');
  assert.ok(fit.lastIndexOf("'.lc-ts'")>fit.lastIndexOf('hide(badge)'),'phone give-way: the readout goes last, after the v476 badge steps');
  // CSS: neutral, no ITM rule for LEAP
  assert.match(C0,/\.lcw>\.lc-h\.lc-ts\{[^}]*color:var\(--silver\)/);
  assert.doesNotMatch(C0,/\.lc-ts\.(rot-ts-itm|itm)/);
});

test('LEAP header: the dark Net P&L (now) / Realised pill is gone from expanded cards',()=>{
  const rc=body('renderLeapCard');
  assert.doesNotMatch(rc,/leapExp\?`\$\{leapPnlNowHtml\(C\)\}\$\{leapRealisedSubHtml\(C\)\}`/);
  assert.doesNotMatch(rc,/<span class="lc-h-now">\$\{leapExp/);
});

const base={openQty:5,avgCostPerShare:33.8,deployed:16901.5,mark:25.89,openLeapMv:12945,leapUnpriced:false,strike:150,
  rawBreakeven:183.8,breakeven:182.85,recovered:474.53,recoveredPct:3,houseMoney:false,houseSurplus:0,netAtRisk:16426.97,unpriced:false};
const labels=h=>[...h.matchAll(/<div class="wl-f[^"]*"><span>([^<]+)<\/span>/g)].map(m=>m[1].replace('&amp;','&'));
const slot3=h=>h.match(/<div class="wl-f wl-cur"><span>Net P&amp;L \(now\)<\/span>(<b[^>]*>[^<]*<\/b>)(<small>[^<]*<\/small>)?<\/div>/);

test('LEAP bar order Avg Cost | Mark | Net P&L (now) | Breakeven | Net at Risk; slot 3 headline + unrealised sub-line',()=>{
  // positive realised (recovered) is NOT repeated in slot 3; headline = Unrealised + Realised (the old pill's netPnlNow)
  const C={...base,unrealised:-3950.4,realised:474.53,netPnlNow:-3475.87};
  const h=F.leapFactsHtml(C);
  assert.deepStrictEqual(labels(h),['Avg Cost','Mark','Net P&L (now)','Breakeven','Net at Risk']);
  const s=slot3(h);assert.ok(s,'slot 3 present');
  assert.strictEqual(s[1],'<b class="r">-$3,475.87</b>');
  assert.strictEqual(s[2],'<small>-$3,950.40 unrealised · -23.4%</small>');
  assert.doesNotMatch(s[0],/realised<|474\.53/,'positive realised stays in the recovery bar only');
  assert.doesNotMatch(h,/<span>Unrealised<\/span>/);
  const up=F.leapFactsHtml({...base,openQty:2,avgCostPerShare:50.01,unrealised:1121.05,realised:377.4,netPnlNow:1498.45});
  assert.strictEqual(slot3(up)[1],'<b class="g">+$1,498.45</b>');
  assert.strictEqual(slot3(up)[2],'<small>+$1,121.05 unrealised · +11.2%</small>');
});

test('LEAP slot 3: negative campaign realised is appended so the headline reconciles; unpriced is a bare —',()=>{
  const neg=F.leapFactsHtml({...base,unrealised:-3950.4,realised:-120,netPnlNow:-4070.4});
  const s=slot3(neg);
  assert.strictEqual(s[1],'<b class="r">-$4,070.40</b>');
  assert.strictEqual(s[2],'<small>-$3,950.40 unrealised · -23.4% · -$120.00 realised</small>');
  assert.strictEqual(Math.round((-3950.4-120)*100)/100,-4070.4,'unrealised + realised = headline');
  const un=F.leapFactsHtml({...base,mark:null,openLeapMv:null,leapUnpriced:true,unpriced:true,unrealised:null,realised:474.53,netPnlNow:null});
  assert.strictEqual(slot3(un)[0],'<div class="wl-f wl-cur"><span>Net P&amp;L (now)</span><b class="m">—</b></div>');
  // closed campaign (no open contracts): headline is the realised result; sub-line says so, or shows the loss
  const cl=F.leapFactsHtml({...base,openQty:0,unrealised:0,realised:2998.7,netPnlNow:2998.7});
  assert.strictEqual(slot3(cl)[1]+slot3(cl)[2],'<b class="g">+$2,998.70</b><small>all realised</small>');
  const cln=F.leapFactsHtml({...base,openQty:0,unrealised:0,realised:-120,netPnlNow:-120});
  assert.strictEqual(slot3(cln)[2],'<small>-$120.00 realised</small>');
  // a priced LEAP with an unpriced open short is still unpriced overall (same rule as the old pill)
  const sh=F.leapFactsHtml({...base,unpriced:true,unrealised:null,realised:0,netPnlNow:null});
  assert.match(slot3(sh)[1],/<b class="m">—<\/b>/);
  // Net P&L stays 600 in the LEAP bar like the Wheel bar
  assert.match(C0,/\.lcw\.lc-facts\.wl-f\.wl-cur>b\{font-weight:600\}/);
});

test('Wheel: softer dotted Roll cue (solid only on hover); separator only with a cue',()=>{
  assert.match(C0,/\.rot-roll-cue\{[^}]*text-decoration:underlinedotted1px;[^}]*text-decoration-color:rgba\(255,255,255,\.3\)/);
  assert.match(C0,/\.rot-roll-cue:hover\{[^}]*text-decoration-style:solid/);
  const rw=body('renderRotationWindow');
  assert.match(rw,/\$\{_pctHtml&&_rollCue\?'<span class="rot-sep" aria-hidden="true"><\/span>':''\}/);
  assert.match(rw,/const _rollCue=_cue\?/);
});

// Browser: demo LEAPs and Wheels at desktop and phone widths.
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'../app');
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.woff2':'font/woff2'};
function serve(){return new Promise(res=>{const s=http.createServer((q,r)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(['/demo','/app','/app/','/'].includes(u))u='/index.html';const fp=path.normalize(path.join(ROOT,u));if(!fp.startsWith(ROOT)){r.writeHead(403);r.end();return;}fs.readFile(fp,(e,d)=>{if(e){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':MIME[path.extname(fp)]||'application/octet-stream'});r.end(d);});});s.listen(0,'127.0.0.1',()=>res(s));});}

test('demo: LEAP header has no pill, "to strike" beside the actions, slot 3 Net P&L; Wheel unrolled cards stay clean',async()=>{
  const{chromium}=require('playwright');
  const server=await serve();const url=`http://127.0.0.1:${server.address().port}/demo`;
  const browser=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    for(const w of [1280,1024,414,390,375,360]){
      const phone=w<700;
      const ctx=await browser.newContext({viewport:{width:w,height:1200},isMobile:phone,hasTouch:phone,deviceScaleFactor:1});
      await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/,r=>r.abort());
      const page=await ctx.newPage();
      await page.goto(url,{waitUntil:'networkidle'});
      await page.evaluate(()=>{switchView('options');toggleShowClosedLeaps(true);});
      await page.waitForFunction(ph=>!!document.querySelector(ph?'.leap-card.lc[data-ticker="AAPL"] .lc-ts-tile':'.leap-card.lc[data-ticker="AAPL"] .lc-ts')&&!!document.querySelector('.leap-card.lc[data-ticker="TSLA"]'),phone,{timeout:20000});
      await page.evaluate(()=>document.fonts&&document.fonts.ready);await page.waitForTimeout(300);
      const L=await page.evaluate(()=>[...document.querySelectorAll('.leap-card.lc')].map(c=>{
        const h=c.querySelector('.lc-h'),cr=c.getBoundingClientRect(),ts=h.querySelector('.lc-ts');
        const vis=e=>!!e&&e.getBoundingClientRect().width>1&&getComputedStyle(e).display!=='none';
        const more=c.querySelector('.card-more'),cl=c.querySelector('.lc-acts-cluster');const acts=vis(cl)?cl:more;
        const cur=c.querySelector('.lc-facts .wl-cur');const dbgS=[...h.querySelectorAll(".lc-h-right>*,.lc-acts-cluster>*")].map(e=>e.className.split(" ")[0]+Math.round(e.getBoundingClientRect().left)+"-"+Math.round(e.getBoundingClientRect().right)).join(",");
        return{dbg:dbgS,t:c.dataset.ticker,hdr:+h.getBoundingClientRect().height.toFixed(1),pill:vis(h.querySelector('.lc-h-now b')),
          ts:vis(ts)?ts.textContent.trim():null,tsR:vis(ts)?ts.getBoundingClientRect().right:0,actsL:acts.getBoundingClientRect().left,actsR:acts.getBoundingClientRect().right,
          cardL:cr.left,cardR:cr.right,tsColor:ts?getComputedStyle(ts).color:'',silver:getComputedStyle(h).getPropertyValue('--silver'),
          spot:(()=>{const sp=h.querySelector('.lc-spot');const m=sp&&sp.textContent.match(/\$([\d,]+\.\d+)/);return m?+m[1].replace(/,/g,''):null;})(),strike:+((c.querySelector('.lc-ct')||{}).textContent||'').replace(/.*\$(\d+(?:\.\d+)?)C.*/,'$1'),
          labels:[...c.querySelectorAll('.lc-facts>.wl-f>span')].map(s=>s.textContent.trim()),
          curW:cur?+getComputedStyle(cur.querySelector('b')).fontWeight:0,curB:cur?cur.querySelector('b').textContent.trim():'',curSub:cur&&cur.querySelector('small')?cur.querySelector('small').textContent.trim():''};
      }));
      for(const c of L){
        assert.ok(c.actsR<=c.cardR+0.5&&c.actsL>=c.cardL-0.5,`${c.t} @${w}: actions inside the card (${c.actsL}-${c.actsR} vs ${c.cardL}-${c.cardR})`);
        assert.strictEqual(c.pill,false,`${c.t} @${w}: no Net P&L pill in the expanded header`);
        if(phone)assert.strictEqual(c.hdr,53.4,`${c.t} @${w}: header height parity`);
        if(c.t==='TSLA')continue;
        // v505: phone open cards add the 6th "To Strike" tile (and drop the header chip); desktop keeps 5 tiles + the chip
        assert.deepStrictEqual(c.labels,phone?['Avg Cost','Mark','Net P&L (now)','Breakeven','Net at Risk','To Strike']:['Avg Cost','Mark','Net P&L (now)','Breakeven','Net at Risk'],`${c.t} @${w}`);
        assert.strictEqual(c.curW,600,`${c.t} @${w}: Net P&L weight`);
        assert.match(c.curB,/^[+-]\$[\d,]+\.\d\d$|^—$/);
        assert.match(c.curSub,/^[+-]\$[\d,]+\.\d\d unrealised · [+-]\d+\.\d%( · -\$[\d,]+\.\d\d realised)?$/,`${c.t} @${w}: ${c.curSub}`);
        if(phone)assert.strictEqual(c.ts,null,`${c.t} @${w}: no header chip on phone (it is the To Strike tile)`);
        if(!phone){
          assert.ok(c.ts,`${c.t} @${w}: to strike visible`);
          assert.match(c.ts,/^[+-]\d+\.\d% to strike$/);
          const want=(c.strike-c.spot)/c.spot*100;assert.strictEqual(c.ts,(want>=0?'+':'')+want.toFixed(1)+'% to strike',`${c.t} @${w}: spot denominator`);
          assert.ok(c.tsR<=c.actsL+0.5,`${c.t} @${w}: readout left of the actions`);
          if(!phone)assert.ok(c.actsL-c.tsR<40,`${c.t} @${w}: readout right beside the actions (${c.actsL-c.tsR}px ts ${c.tsR} acts ${c.actsL}-${c.actsR} ${c.dbg})`);
        }
      }
      // Wheel: only the rolled INTC and NVDA (v482) cards have a cue/separator; unrolled cards show nothing extra
      await page.evaluate(()=>switchView('positions'));
      await page.waitForFunction(()=>!!document.querySelector('.wc[data-ticker="INTC"] .rot-roll-cue')&&!!document.querySelector('.wc[data-ticker="KO"]'),null,{timeout:20000});
      // v483: the separator only renders once the spot quote gives a "to strike" readout; wait for both rolled cards' quotes (was a race)
      await page.waitForFunction(()=>['INTC','NVDA'].every(t=>!!document.querySelector(`.wc[data-ticker="${t}"] .rot-header .rot-to-strike`)),null,{timeout:20000});
      const W=await page.evaluate(()=>[...document.querySelectorAll('.wc')].map(c=>({t:c.dataset.ticker,cue:!!c.querySelector('.rot-header .rot-roll-cue'),sep:!!c.querySelector('.rot-header .rot-sep'),
        sepVis:(()=>{const s=c.querySelector('.rot-header .rot-sep');return !!s&&getComputedStyle(s).display!=='none';})()})));
      for(const c of W){
        if(c.t==='INTC'||c.t==='NVDA'){assert.ok(c.cue,c.t+' cue');assert.strictEqual(c.sepVis,!phone,`${c.t} separator ${phone?'hidden on phone':'visible on desktop'}`);}
        else{assert.strictEqual(c.cue,false,`${c.t} @${w}: no cue on an unrolled leg`);assert.strictEqual(c.sep,false,`${c.t} @${w}: no separator on an unrolled leg`);}
      }
      await ctx.close();
    }
  }finally{await browser.close();await new Promise(r=>server.close(r));}
});
