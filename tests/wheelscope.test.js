// wheelscope.test.js — v477 Wheel card scope separation (Marc's spec).
// (a) Header OTM/ITM % and the trade row "To strike" % are one number: (Strike − Spot) / Spot.
// (b) Metric bar order Collateral | Realised | Net P&L (now) | AROC | Days in cycle; Net P&L (now) has no roll/chain sub-line.
// (c) Chain cue (header "Roll …", active row "Chain …"): % = round(Chain Net P&L (now) / Chain Net Credit × 100), only with
//     2+ legs, credit > 0 and a priced open leg; dollars only on a net-debit roll; hidden on single legs and unpriced options.
const test=require('node:test');const assert=require('node:assert');
const{extractFn}=require('./extract');const{appJs,appCss}=require('./appsrc');
const JS=appJs(),CSS=appCss();
const F=new Function(['toStrike','wheelMoneyness','strikeMoneyness','chainCapturedNow','chainCueText'].map(extractFn).join('\n')+'\nreturn{toStrike,wheelMoneyness,strikeMoneyness,chainCapturedNow,chainCueText};')();
const body=name=>{const i=JS.indexOf('function '+name+'(');return JS.slice(i,JS.indexOf('\nfunction ',i+10));};

test('(a) header OTM % equals the To strike % (spot denominator) for puts and calls, OTM and ITM',()=>{
  const cases=[[24.8,23.5,'P'],[24.8,26,'P'],[158.4,165,'C'],[145.2,140,'C'],[69.8,68,'P'],[100,100,'C'],[100,100,'P'],[16.4,15.5,'P']];
  for(const[spot,k,type]of cases){
    const m=F.wheelMoneyness(spot,k,type),ts=F.toStrike(spot,k);
    const want=Math.abs((k-spot)/spot*100);
    assert.ok(Math.abs(m.pct-want)<1e-9,`${type} ${k}@${spot}: header uses spot denominator`);
    assert.ok(Math.abs(Math.abs(ts.pct)-want)<1e-9,`${type} ${k}@${spot}: To strike uses spot denominator`);
    assert.strictEqual(m.text,ts.text.split(' · ')[0]+' to strike',`${type} ${k}@${spot}: header = To strike % (v478)`);
    const itm=type==='P'?spot<=k:spot>=k;
    assert.strictEqual(m.itm,itm);assert.match(m.text,/^[+-]\d+\.\d% to strike$/);
  }
  // INTC demo-like put: strike-denominated would print 5.5%, spot-denominated 5.2%
  assert.strictEqual(F.wheelMoneyness(24.8,23.5,'P').text,'-5.2% to strike');
  assert.strictEqual(F.toStrike(24.8,23.5).text,'-5.2% · $1.30');
  assert.strictEqual(F.wheelMoneyness(null,23.5,'P'),null);assert.strictEqual(F.wheelMoneyness(24.8,0,'P'),null);
  // wiring: the wheel header (and the stepper sub-label) use wheelMoneyness on the same spot the trade list gets
  const rw=body('renderRotationWindow');
  assert.match(rw,/const _mny=openLegForDTE\?wheelMoneyness\(rawP,_strike,openLegForDTE\.action==='CSP'\?'P':'C'\):null;/);
  assert.match(rw,/const _L=\{ticker:wheel\.ticker,spot:rawP,/);
  assert.match(body('wheelListCells'),/r\.ts=toStrike\(L\.spot,\+t\.strike\)\.text;/);
  // LEAP header keeps its own strike-denominated moneyness (out of scope)
  assert.strictEqual(F.strikeMoneyness(110,100,'C').text,'10.0% ITM');
});

test('(b) metric bar order is Collateral | Realised | Net P&L (now) | AROC | Days in cycle; Net P&L (now) has no sub-line',()=>{
  const rw=body('renderRotationWindow');
  assert.match(rw,/<div class="wl-facts wl-mbox">\$\{_f2\}\$\{_pair\?_fTs:\'\'\}\$\{_fPrem\}\$\{_fCur\}\$\{_f3\}\$\{_fCall\}\$\{_fTot\}\$\{_fAroc\}\$\{_fDays\}\$\{_pair\?\'\':_fTs\}<\/div>/); // v506: _fTs is the phone-only 6th tile ('' on desktop)
  const cur=rw.match(/const _fCur=([^\n]*)/)[1];
  assert.doesNotMatch(cur,/_capLine|<small|wl-chain-cap/,'no roll/chain sub-line');
  assert.match(cur,/<span>Net P&amp;L \(now\)<\/span><b class="m">—<\/b><\/div>/,'unpriced — fallback kept');
  assert.doesNotMatch(rw,/wl-chain-cap/);
});

test('(c) chain cue: credit roll shows dollars and %, net-debit roll dollars only, single leg and unpriced hide',()=>{
  // credit roll: chain net credit $670, buy-back $656 → now +$14, 2%
  const credit=F.chainCapturedNow(670,656,3);
  assert.deepStrictEqual(F.chainCueText(credit,'Roll'),{tone:'g',pct:2,text:'Roll +$14 · 2% of $670'});
  assert.deepStrictEqual(F.chainCueText(credit,'Chain'),{tone:'g',pct:2,text:'Chain +$14.00 · 2% of $670'});
  assert.strictEqual(F.chainCueText(F.chainCapturedNow(1234.5,100,2),'Chain').text,'Chain +$1,134.50 · 92% of $1,235');
  const loss=F.chainCapturedNow(670,1313,2);
  assert.deepStrictEqual(F.chainCueText(loss,'Roll'),{tone:'r',pct:-96,text:'Roll -$643 · -96% of $670'});
  // %: Math.round((Chain Net P&L (now) / Chain Net Credit) * 100)
  assert.strictEqual(F.chainCueText(F.chainCapturedNow(300,199,2),'Roll').pct,Math.round(101/300*100));
  // net-debit roll (credit <= 0): dollars only, no %
  const debit=F.chainCapturedNow(-200,200,3);
  assert.deepStrictEqual(F.chainCueText(debit,'Roll'),{tone:'r',pct:null,text:'Roll -$400'});
  assert.deepStrictEqual(F.chainCueText(debit,'Chain'),{tone:'r',pct:null,text:'Chain -$400.00'});
  assert.strictEqual(F.chainCueText(F.chainCapturedNow(0,50,2),'Roll').text,'Roll -$50');
  // single unrolled leg and unpriced open option: nothing
  assert.strictEqual(F.chainCueText(F.chainCapturedNow(200,100,1),'Roll'),null);
  assert.strictEqual(F.chainCueText(F.chainCapturedNow(200,null,3),'Roll'),null);
  assert.strictEqual(F.chainCueText(F.chainCapturedNow(200,undefined,3),'Chain'),null);
  // wiring: header cue sits right after the OTM readout and opens the Chain cashflow popover; the active row uses the same text
  const rw=body('renderRotationWindow');
  assert.match(rw,/\$\{_pctHtml\}\$\{_pctHtml&&_rollCue\?'<span class="rot-sep" aria-hidden="true"><\/span>':''\}\$\{_rollCue\}/,'cue beside the to-strike readout');
  assert.match(rw,/class="rot-roll-cue \$\{_cue\.tone\}"[^`]*onclick="event\.stopPropagation\(\);wheelChainCashflow\('\$\{wheel\.id\}','\$\{_curOpt\.id\}'\)"/);
  assert.match(body('wheelRowChainCue'),/chainCueText\(chainCapturedNow\(c\.net,cv,c\.trades\.length\),'Chain'\)/);
  assert.strictEqual((body('wheelListCells').match(/wheelRowChainCue\(L\.trades,t,cv\)/g)||[]).length,2,'typed and live marks both carry the cue');
  assert.match(body('openCapturedHtml'),/wheelChainCashflow\(/);
  assert.match(JS,/window\.wheelChainCashflow\s*=\s*wheelChainCashflow/);
});

test('v478 header "to strike": OTM put, ITM put, OTM call, ITM call — signed %, ITM gets the muted amber tint class',()=>{
  const C=[
    ['OTM put', 100,95,'P','-5.0% to strike',false],
    ['ITM put', 100,105,'P','+5.0% to strike',true],
    ['OTM call',100,105,'C','+5.0% to strike',false],
    ['ITM call',100,95,'C','-5.0% to strike',true],
  ];
  for(const[name,spot,k,type,text,itm]of C){
    const m=F.wheelMoneyness(spot,k,type);
    assert.strictEqual(m.text,text,name);
    assert.strictEqual(m.itm,itm,name);
    assert.strictEqual(m.cls,itm?'rot-ts-itm':'',name+': tint class');
    assert.strictEqual(F.toStrike(spot,k).text.split(' · ')[0]+' to strike',text,name+': same helper as the column');
  }
  const rw=body('renderRotationWindow');
  assert.match(body('wheelMoneyness'),/toStrike\(/,'built from the To strike helper');
  assert.match(rw,/<span class="rot-to-strike\$\{_mny\.cls\?' '\+_mny\.cls:''\}">\$\{_mny\.text\}<\/span>/);
  assert.match(rw,/<span class="wl-leg-ts\$\{_mny&&_mny\.cls\?' '\+_mny\.cls:''\}">\$\{_mny\?` · \$\{_mny\.text\}`:''\}<\/span>/,'stepper sub-label uses the same wording and tint');
  assert.match(rw,/\$\{_pctHtml\}\$\{_pctHtml&&_rollCue\?'<span class="rot-sep" aria-hidden="true"><\/span>':''\}\$\{_rollCue\}/,'muted separator only when both show');
  assert.doesNotMatch(rw,/% OTM|% ITM/);
  // styles: neutral OTM, muted amber ITM (header + stepper), thin muted separator hidden with the readout on phone
  const c=CSS.replace(/\s+/g,'');
  assert.match(c,/\.rot-to-strike\{[^}]*color:var\(--silver\)/);
  assert.match(c,/\.rot-to-strike\.rot-ts-itm,\.wl-leg-ts\.rot-ts-itm\{color:var\(--ts-itm\)/);
  assert.match(c,/\.rot-sep\{[^}]*width:1px/);
  assert.match(c,/\.wc>\.rot-header\.rot-to-strike,\.wc>\.rot-header\.rot-sep\{display:none!important\}/);
});

// Browser (demo INTC active rolled chain): live labels, cue text = row text, popover opens, and the header holds at phone widths.
const http=require('http'),fs=require('fs'),path=require('path');
const ROOT=path.join(__dirname,'../app');
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css','.js':'text/javascript','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.woff2':'font/woff2'};
function serve(){return new Promise(res=>{const s=http.createServer((q,r)=>{let u=decodeURIComponent((q.url||'/').split('?')[0]);if(['/demo','/app','/app/','/'].includes(u))u='/index.html';const fp=path.normalize(path.join(ROOT,u));if(!fp.startsWith(ROOT)){r.writeHead(403);r.end();return;}fs.readFile(fp,(e,d)=>{if(e){r.writeHead(404);r.end();return;}r.writeHead(200,{'Content-Type':MIME[path.extname(fp)]||'application/octet-stream'});r.end(d);});});s.listen(0,'127.0.0.1',()=>res(s));});}

test('demo Wheel cards: order, OTM = To strike, chain cue → popover, header in bounds at 360/375/390/414/1024/1280',async()=>{
  const{chromium}=require('playwright');
  const server=await serve();const base=`http://127.0.0.1:${server.address().port}`;
  const browser=await chromium.launch({channel:'chrome',args:['--disable-dev-shm-usage']});
  try{
    for(const w of [1280,1024,414,390,375,360]){
      const phone=w<700;
      const ctx=await browser.newContext({viewport:{width:w,height:1000},isMobile:phone,hasTouch:phone,deviceScaleFactor:1});
      await ctx.route(/ads-twitter\.com|analytics\.twitter\.com|static\.ads-twitter|t\.co\/i\/adsct|x\.com\/i\/adsct/,r=>r.abort()); // never fire the X pixel
      const page=await ctx.newPage();
      await page.goto(`${base}/demo`,{waitUntil:'networkidle'});
      await page.evaluate(()=>switchView('positions'));
      await page.waitForSelector('.wc[data-ticker="INTC"] .wl-facts');
      await page.waitForFunction(()=>!!document.querySelector('.wc[data-ticker="INTC"] .rot-roll-cue')&&!!document.querySelector('.wc[data-ticker="INTC"] .rot-to-strike')&&!!document.querySelector('.wc[data-ticker="PEP"] .rot-to-strike'),null,{timeout:15000});
      await page.evaluate(()=>document.fonts&&document.fonts.ready);
      const r=await page.evaluate(()=>[...document.querySelectorAll('.wc')].filter(c=>c.getBoundingClientRect().width>0).map(c=>{
        const cr=c.getBoundingClientRect(),h=c.querySelector('.rot-header');
        const vis=el=>{const b=el.getBoundingClientRect(),st=getComputedStyle(el);return b.width>1&&st.display!=='none'&&st.visibility!=='hidden';};
        // rightmost visible header control (desktop actions sit in display:contents wrappers, so measure their buttons)
        const ctl=[...h.querySelectorAll('button,.card-more>summary,.card-more')].filter(vis);const a=ctl.sort((x,y)=>x.getBoundingClientRect().right-y.getBoundingClientRect().right).pop();
        const kids=[...h.children].filter(vis).map(e=>e.getBoundingClientRect());
        const top=Math.min(...kids.map(b=>b.top)),rows=new Set(kids.map(b=>Math.round((b.top+b.bottom)/2/12))).size;
        const cue=h.querySelector('.rot-roll-cue'),mny=h.querySelector('.rot-to-strike');
        const row=c.querySelector('.trow .cap-chain-cue');
        return{t:c.dataset.ticker,hdr:+h.getBoundingClientRect().height.toFixed(1),aR:a?a.getBoundingClientRect().right:0,cR:cr.right,
          labels:[...c.querySelectorAll('.wl-facts>.wl-f>span')].map(s=>s.textContent.trim()),curSmall:!!c.querySelector('.wl-cur small'),
          cue:cue&&vis(cue)?cue.textContent.trim():null,cueR:cue&&vis(cue)?cue.getBoundingClientRect().right:null,cueL:cue&&vis(cue)?cue.getBoundingClientRect().left:null,
          mny:mny&&vis(mny)?mny.textContent.trim():null,mnyR:mny&&vis(mny)?mny.getBoundingClientRect().right:null,
          ts:[...c.querySelectorAll('.trow')].map(t=>{const s=t.querySelector('.tr-to,[data-col="ts"]');return s?s.textContent:'';}).join('|'),
          rowCue:row?row.textContent.replace(/\s+/g,' ').trim():null,leg:(c.querySelector('.wl-leg-ts')||{}).textContent||''};
      }));
      const intc=r.find(x=>x.t==='INTC');assert.ok(intc,'INTC chain card');
      assert.deepStrictEqual(intc.labels.slice(0,3),['Collateral','Realised','Net P&L (now)'],`@${w} order`);
      assert.match(intc.labels[3],/^(AROC|ROC|Cycle return)$/,`@${w} 4th is AROC`);
      assert.strictEqual(intc.labels[4],'Days in cycle',`@${w} 5th is Days in cycle`);
      if(phone){assert.strictEqual(intc.labels.length,6,`@${w} phone put stage: 5 metrics + the v506 To Strike tile`);assert.strictEqual(intc.labels[5],'To Strike',`@${w} 6th tile`);}else assert.strictEqual(intc.labels.length,5,`@${w} put stage has exactly 5 metrics`);
      for(const c of r){
        assert.strictEqual(c.curSmall,false,`${c.t} @${w}: Net P&L (now) has no sub-line`);
        assert.ok(c.aR>0&&c.aR<=c.cR+0.5,`${c.t} @${w}: actions inside the card (${c.aR} > ${c.cR})`);
        assert.strictEqual(c.hdr,phone?53.4:57.1,`${c.t} @${w}: header height`);
        if(c.cue)assert.ok(c.cueR<=c.cR+0.5,`${c.t} @${w}: cue inside`);
      }
      if(!phone){
        assert.match(intc.cue||'',/^Roll [+-]\$[\d,]+( · -?\d+% of \$[\d,]+)?$/,`@${w} header cue`);
        assert.ok(intc.mny&&intc.cueL>=intc.mnyR-0.5&&intc.cueL-intc.mnyR<40,`@${w} cue right beside the OTM readout ${intc.mnyR} ${intc.cueL}`);
      }
      // header % and the open row's To strike % agree (desktop shows both)
      if(!phone){
        const pct=s=>{const m=String(s).match(/(\d+\.\d)%/);return m?m[1]:null;};
        await page.evaluate(()=>{const c=document.querySelector('.wc[data-ticker="INTC"]');if(c&&!c.querySelector('.trow'))c.querySelector('.rot-header').click();});
        await page.waitForSelector('.wc[data-ticker="INTC"] .trow');
        const pair=await page.evaluate(()=>{const c=document.querySelector('.wc[data-ticker="INTC"]');const row=[...c.querySelectorAll('.trow')].find(t=>t.querySelector('.cap-chain-cue'));
          const tsCell=row?[...row.querySelectorAll('span,div')].map(e=>e.textContent.trim()).find(x=>/^[+-]?\d+\.\d% · \$/.test(x)):null;
          return{hdr:c.querySelector('.rot-to-strike').textContent,ts:tsCell,rowCue:row?row.querySelector('.cap-chain-cue').textContent.replace(/\s+/g,' ').trim():null,hdrCue:c.querySelector('.rot-roll-cue').textContent.trim()};});
        assert.ok(pair.ts,`@${w} open row To strike cell`);
        assert.strictEqual(pct(pair.hdr),pct(pair.ts),`@${w} header ${pair.hdr} vs To strike ${pair.ts}`);
        assert.match(pair.rowCue,/^Chain [+-]\$[\d,]+\.\d\d · -?\d+% of \$[\d,]+$/,`@${w} row cue`);
        assert.strictEqual(pair.rowCue.replace(/^Chain /,'').replace(/\.\d\d /,' ').split(' · ')[1],pair.hdrCue.split(' · ')[1],'row and header agree on % of $credit');
        // header cue opens the Chain cashflow popover
        await page.click('.wc[data-ticker="INTC"] .rot-roll-cue');
        await page.waitForSelector('#sel-panel:not([hidden])');
        const kind=await page.$eval('#sel-kind',e=>e.textContent);
        assert.match(kind,/^Chain cashflow/,`@${w} popover kind ${kind}`);
        assert.ok((await page.$$('.wc[data-ticker="INTC"] .trow.sel')).length>=3,'chain rows selected');
      }
      await ctx.close();
    }
  }finally{await browser.close();await new Promise(r=>server.close(r));}
});
