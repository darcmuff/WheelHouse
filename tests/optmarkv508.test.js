// v508: the SPCX 9 Dec 2026 option-mark fix.
//  1. steadyMark integrates the clamped delta exactly (a put's delta stops at 0, it does not drop gamma and print $0.01).
//  2. optchain replaces a Cboe snapshot older than 15 min in US regular hours with Nasdaq's current bid/ask, and flags it so the
//     client never applies Cboe's stale spot gap on top of it.
const test=require('node:test');const assert=require('node:assert');const{extractFn}=require('./extract');
const S=new Function(['clampedDeltaMove','isRegularSession','steadyMark'].map(extractFn).join('\n')+'\nreturn{clampedDeltaMove,isRegularSession,steadyMark};')();
const{getMarks,isUsRegularHours}=require('../netlify/functions/optchain.js');
const near=(a,b,e=1e-9)=>assert.ok(Math.abs(a-b)<=e,`${a} !≈ ${b}`);

// ── steadyMark: SPCX 11 Dec 2026 $120 put, Cboe 12:33Z: bid .28 / ask .29 (mid .285), Δ -0.0633, Γ 0.0116, spot 131.82 ──
const spcx={bid:0.28,ask:0.29,last:0.27,delta:-0.0633,gamma:0.0116};
const PO={strike:120,type:'P',regular:true};
test('SPCX today: 131.82 → 138.36 gives ≈ $0.11, not $0.01',()=>{
  const r=S.steadyMark(spcx,131.82,138.36,null,PO);
  assert.strictEqual(r.why,'adjusted');
  assert.ok(r.mark>0.10&&r.mark<0.13,String(r.mark));
  assert.strictEqual(r.mark,0.11);
});
test('the same put, rising stock: monotonic non-increasing, never above the mid, never negative (dS 0…+50)',()=>{
  const mid=0.285;let prev=Infinity;
  for(const dS of [0,1,2,4,6,6.54,8,12,20,35,50]){
    const m=mid+S.clampedDeltaMove(-0.0633,0.0116,dS,-1,0);
    assert.ok(m<=mid+1e-12,`dS ${dS}: ${m} above mid`);assert.ok(m>=-1e-12||dS>0,`dS ${dS}: ${m}`);
    assert.ok(m<=prev+1e-12,`dS ${dS}: ${m} rose from ${prev}`);prev=m;
  }
  // delta reaches 0 at s = 0.0633/0.0116 = 5.4569 and the option stops falling: the move is flat from there on
  const floor=0.285+S.clampedDeltaMove(-0.0633,0.0116,12,-1,0);
  near(floor,0.285-0.0633**2/(2*0.0116),1e-9);
  near(S.clampedDeltaMove(-0.0633,0.0116,50,-1,0),S.clampedDeltaMove(-0.0633,0.0116,12,-1,0));
  assert.ok(floor>0.10&&floor<0.13);
});
test('dS +12 through steadyMark (within the 12% gap guard): ≈ $0.11, ≤ mid',()=>{
  const r=S.steadyMark(spcx,131.82,143.82,null,PO); // gap 9.1%
  assert.strictEqual(r.mark,0.11);assert.ok(r.mark<=0.29&&r.mark>0);
});
test('dS +50 (38% gap) is past the guard: the delayed mid is kept, never a negative or a $0.01',()=>{
  const r=S.steadyMark(spcx,131.82,181.82,null,{...PO,strike:100});
  assert.deepStrictEqual(r,{mark:0.29,why:'mid'});
});
test('put, stock falls $30: delta hits the -1 bound at $24 and the last $6 moves 1-for-1',()=>{
  // Δ -0.4, Γ 0.025: bound reached at (1-0.4)/0.025 = 24 → 0.4·24 + ½·0.025·576 = 16.8, then 6·1 → 22.8
  near(S.clampedDeltaMove(-0.4,0.025,-30,-1,0),22.8,1e-9);
  const r=S.steadyMark({bid:3.9,ask:4.1,delta:-0.4,gamma:0.025},300,270,null,{strike:250,type:'P',regular:true}); // 10% fall
  assert.strictEqual(r.why,'adjusted');assert.strictEqual(r.mark,26.8);                       // 4.0 + 22.8
  assert.ok(r.mark-4<=30,'never more than 1-for-1 with the stock');
});
test('put reaching the -1 bound: exact piecewise sum (Δ -0.9, Γ 0.2, dS -3.5)',()=>{
  near(S.clampedDeltaMove(-0.9,0.2,-3.5,-1,0),3.475,1e-9); // 0.475 up to the bound, then 3.0 at -1
  near(S.clampedDeltaMove(-0.9,0.2,-0.4,-1,0),0.9*0.4+0.5*0.2*0.16,1e-9); // not yet at the bound: plain quadratic
});
test('put at -30 really hits the -1 bound and moves one-for-one beyond it',()=>{
  // Δ -0.5, Γ 0.1: Δ reaches -1 after 5 down. 0.5·5·... = 5·0.5+½·0.1·25 = 3.75, then 25 more at -1 → 28.75
  near(S.clampedDeltaMove(-0.5,0.1,-30,-1,0),28.75,1e-9);
  const r=S.steadyMark({bid:5,ask:5.2,delta:-0.5,gamma:0.1},200,170,null,{strike:1000,type:'P',regular:false});
  assert.strictEqual(r.why,'mid'); // outside the regular session nothing is adjusted
  const big=S.clampedDeltaMove(-0.5,0.1,-30,-1,0);assert.ok(big<=30,'never more than 1-for-1');
});
test('call hits the 1 bound on a rally, and the 0 bound on a fall',()=>{
  // up: Δ .8, Γ .1 reaches 1 after 2: 1.6+0.2=1.8, then 8 more at 1 → 9.8
  near(S.clampedDeltaMove(0.8,0.1,10,0,1),9.8,1e-9);
  // down: Δ .3, Γ .1 reaches 0 after 3 down: -(0.9-0.45)=-0.45, then flat
  near(S.clampedDeltaMove(0.3,0.1,-10,0,1),-0.45,1e-9);
  near(S.clampedDeltaMove(0.3,0.1,-3,0,1),-0.45,1e-9);
  // through steadyMark: a deep-OTM call can't go negative or print below a cent
  const r=S.steadyMark({bid:0.2,ask:0.3,delta:0.3,gamma:0.1},100,95,null,{strike:130,type:'C',regular:true});
  assert.ok(r.mark>=0.01&&r.mark<0.25,String(r.mark));
  const up=S.steadyMark({bid:4.9,ask:5.1,delta:0.8,gamma:0.1},100,110,null,{strike:100,type:'C',regular:true}); // gap 10%
  assert.strictEqual(up.mark,14.8);
});
test('sign/direction/zero cases of the integral',()=>{
  assert.strictEqual(S.clampedDeltaMove(-0.3,0.02,0,-1,0),0);
  assert.strictEqual(S.clampedDeltaMove(-0.3,null,2,-1,0),-0.6);          // no gamma: linear
  assert.strictEqual(S.clampedDeltaMove(-0.3,-0.5,2,-1,0),-0.6);          // negative gamma ignored
  assert.strictEqual(S.clampedDeltaMove(0.03,0.01,5,-1,0),0);              // put delta starts above 0: clamped from the start
  assert.strictEqual(S.clampedDeltaMove(-1.2,0,-4,-1,0),4);                // starts below -1: clamped to -1
  near(S.clampedDeltaMove(-0.5,0.02,3,-1,0),-0.5*3+0.5*0.02*9,1e-12);
});
test('the cent floor applies only to a mark that came out at zero or below; no bid floor',()=>{
  // a fall to ~0: bid 0.28 is NOT a floor — the mark is allowed to go well under the bid
  const r=S.steadyMark(spcx,131.82,138.36,null,PO);assert.ok(r.mark<0.28);
  // a call that is hit by a fall to a mark of ≤ 0 is lifted to a cent (and only then)
  const zz=S.steadyMark({bid:0.02,ask:0.03,delta:0.9,gamma:0},100,95,null,{strike:130,type:'C',regular:true}); // 0.025 − 4.5 → clamped by the mid±move room, then ≤ 0
  assert.strictEqual(zz.mark,0.01);
  // a small positive mark is NOT rounded up to a cent
  assert.strictEqual(S.steadyMark({bid:0.02,ask:0.03},100,100,null,{strike:130,type:'C',regular:true}).mark,0.03);
});

// ── optchain ──
const OCC='SPCX261211P00120000';
const WED_RTH=new Date('2026-12-09T16:06:00Z');    // 11:06 ET Wed
const cboeStale={timestamp:'2026-12-09 12:33:24',data:{current_price:131.8215,options:[{option:OCC,bid:0.28,ask:0.29,last_trade_price:0.27,iv:0.7,delta:-0.0633,gamma:0.0116}]}};
const nasdaq=(bid='0.10',ask='0.12')=>({data:{lastTrade:'LAST TRADE: $138.23 (AS OF DEC 9, 2026 11:06 AM ET)',table:{rows:[{drillDownURL:'/market-activity/stocks/spcx/option-chain/call-put-options/spcx--261211c00120000',p_Bid:bid,p_Ask:ask,p_Last:'0.11',c_Bid:'--',c_Ask:'--'}]}}});
const mk=(map,calls)=>async url=>{const k=url.includes('cboe')?'cboe':url.includes('nasdaq')?'nasdaq':'other';calls&&calls.push(k);const v=map(k);if(v instanceof Error)throw v;return v==null?{ok:false,status:403,json:async()=>({})}:{ok:true,json:async()=>v};};
test('isUsRegularHours: ET window, DST, weekends',()=>{
  assert.strictEqual(isUsRegularHours(new Date('2026-12-09T14:29:00Z')),false); // 09:29 EST
  assert.strictEqual(isUsRegularHours(new Date('2026-12-09T14:30:00Z')),true);
  assert.strictEqual(isUsRegularHours(new Date('2026-12-09T20:59:00Z')),true);  // 15:59 EST
  assert.strictEqual(isUsRegularHours(new Date('2026-12-09T21:00:00Z')),false);
  assert.strictEqual(isUsRegularHours(new Date('2026-07-15T13:30:00Z')),true);  // 09:30 EDT
  assert.strictEqual(isUsRegularHours(new Date('2026-07-15T13:29:00Z')),false);
  assert.strictEqual(isUsRegularHours(new Date('2026-12-12T16:00:00Z')),false); // Saturday
});
test('stale Cboe in regular hours → Nasdaq bid/ask used, flagged fresh with its own spot (no Cboe spot gap on top)',async()=>{
  const calls=[];
  const r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?cboeStale:nasdaq(),calls),now:WED_RTH});
  const c=r.contracts[OCC];
  assert.deepStrictEqual(calls,['cboe','nasdaq']);
  assert.strictEqual(c.src,'nasdaq');assert.strictEqual(c.bid,0.10);assert.strictEqual(c.ask,0.12);
  assert.strictEqual(c.fresh,true);assert.strictEqual(c.spot,138.23);
  assert.strictEqual(r.spot,138.23);                       // every contract is fresh → response spot/time are current too
  assert.strictEqual(r.asOf,WED_RTH.toISOString());
  assert.deepStrictEqual(r.sources,['cboe','nasdaq']);
  // client side: markQuoteSpot picks the Nasdaq spot, so live 138.36 vs 138.23 is a $0.13 step on a mid of 0.11, not a $6.54 one
  const markQuoteSpot=new Function(extractFn('markQuoteSpot')+'\nreturn markQuoteSpot;')();
  const qs=markQuoteSpot(c,r);assert.strictEqual(qs,138.23);
  const sm=S.steadyMark(c,qs,138.36,null,PO);
  assert.strictEqual(sm.mark,0.11);                         // Nasdaq mid, untouched (no delta on a Nasdaq row to adjust with)
  // what would happen WITHOUT the flag: Cboe's 131.82 as quote spot with Nasdaq's mid would be a $0.01 wipe-out only if greeks existed
  assert.strictEqual(markQuoteSpot({...c,spot:null},r),null);        // fresh without a spot: no adjustment at all
  assert.strictEqual(markQuoteSpot({bid:1,ask:2},{spot:131.82}),131.82); // ordinary Cboe row keeps the response spot
});
test('a Cboe-style row grafted with Nasdaq bid/ask would NOT be double-adjusted',()=>{
  // the flagged contract has no delta/gamma, so even a wrong quote spot could not move it; belt and braces
  const c={src:'nasdaq',bid:0.10,ask:0.12,delta:null,gamma:null,fresh:true,spot:138.23};
  assert.strictEqual(S.steadyMark(c,131.82,138.36,null,PO).mark,0.11);
});
test('fresh Cboe (≤ 15 min) in regular hours: Nasdaq is not called',async()=>{
  const calls=[];
  const fresh={...cboeStale,timestamp:'2026-12-09 16:00:00'};   // 6 min old
  const r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?fresh:nasdaq(),calls),now:WED_RTH});
  assert.deepStrictEqual(calls,['cboe']);assert.strictEqual(r.contracts[OCC].src,'cboe');assert.ok(!r.contracts[OCC].fresh);
  assert.strictEqual(r.spot,131.8215);
});
test('stale Cboe outside regular hours (pre-open / weekend): Cboe is used as before',async()=>{
  for(const t of ['2026-12-09T13:00:00Z','2026-12-12T16:06:00Z']){
    const calls=[];const r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?cboeStale:nasdaq(),calls),now:new Date(t)});
    assert.deepStrictEqual(calls,['cboe']);assert.strictEqual(r.contracts[OCC].src,'cboe');
  }
});
test('stale Cboe in regular hours but Nasdaq fails / has no quote: Cboe is returned as before',async()=>{
  let r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?cboeStale:null),now:WED_RTH});
  assert.strictEqual(r.contracts[OCC].src,'cboe');assert.strictEqual(r.contracts[OCC].bid,0.28);assert.ok(!r.contracts[OCC].fresh);assert.strictEqual(r.spot,131.8215);
  r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?cboeStale:new Error('net')),now:WED_RTH});
  assert.strictEqual(r.contracts[OCC].src,'cboe');
  r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?cboeStale:nasdaq('--','--')),now:WED_RTH});
  assert.strictEqual(r.contracts[OCC].src,'cboe');assert.strictEqual(r.contracts[OCC].bid,0.28);
});
test('mixed: only the contract Nasdaq quotes is replaced; the response spot stays Cboe\'s',async()=>{
  const B='SPCX261211P00125000';
  const cb={...cboeStale,data:{...cboeStale.data,options:[...cboeStale.data.options,{option:B,bid:0.5,ask:0.6,delta:-0.1,gamma:0.01}]}};
  const r=await getMarks('SPCX',[OCC,B],{fetchImpl:mk(k=>k==='cboe'?cb:nasdaq()),now:WED_RTH});
  assert.strictEqual(r.contracts[OCC].src,'nasdaq');assert.strictEqual(r.contracts[B].src,'cboe');assert.ok(!r.contracts[B].fresh);
  assert.strictEqual(r.spot,131.8215);
});
test('Nasdaq with no underlying price: flagged fresh with spot null → client skips adjustment',async()=>{
  const nd=nasdaq();nd.data.lastTrade='';
  const r=await getMarks('SPCX',[OCC],{fetchImpl:mk(k=>k==='cboe'?cboeStale:nd),now:WED_RTH});
  const c=r.contracts[OCC];assert.strictEqual(c.fresh,true);assert.strictEqual(c.spot,null);
  const markQuoteSpot=new Function(extractFn('markQuoteSpot')+'\nreturn markQuoteSpot;')();
  assert.strictEqual(markQuoteSpot(c,r),null);
});
