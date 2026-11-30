// leaptranches.test.js — v472 LEAP "Tranches" drop-down: per-fill breakdown (display only) and collapsed-by-default render.
// Buys: FIFO-allocated open qty, unrealised = (mark - fill) * open qty * 100 - fees pro-rated to the open share.
// Sells: realised = the weighted-average trim P&L the campaign ledger books for that sell. Campaign figures unchanged.
const test=require('node:test');const assert=require('node:assert');
const{extractFn}=require('./extract');
const names=['leapLot','leapLotsFrom','leapRunLots','leapTrancheRows','fmtMoney','fmt2','esc','_fdShort','leapTranchesHtml','leapTranchesToggle'];
const F=new Function('const leapTranchesOpen=new Set();\n'+names.map(extractFn).join('\n')+'\nreturn {'+names.join(',')+',leapTranchesOpen};')();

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
  const h=F.leapTranchesHtml(L);
  const lastCell=h.match(/<div class="lc-tr-r" role="row">(?:<span role="cell">[\s\S]*?<\/span>){4}<span role="cell">([\s\S]*?)<\/span><\/div>/);
  assert.ok(lastCell);assert.strictEqual(lastCell[1],'—');
});

test('render: collapsed by default (aria-expanded=false, panel hidden), labelled with the fill count, carries the note',()=>{
  const L=leap({lots:[buy('2026-01-02',2,20,0),buy('2026-02-01',1,22,0),sell('2026-03-01',1,30,0.65),buy('2026-04-01',1,24,0)]});
  const h=F.leapTranchesHtml(L);
  assert.match(h,/<button type="button" class="lc-tr-btn" aria-expanded="false" aria-controls="lc-tr-L1"/);
  assert.match(h,/Tranches \(4\)/);
  assert.match(h,/<div class="lc-tr-p" id="lc-tr-L1" hidden>/);
  assert.match(h,/Per-fill breakdown only\. Campaign Net P&amp;L \(now\), Cash Back and Net at Risk above use weighted-average cost and are the figures of record\./);
  assert.match(h,/Buy 2/);assert.match(h,/Sell 1/);
  assert.strictEqual((h.match(/class="lc-tr-r" role="row"/g)||[]).length,4);
});

test('toggle flips aria-expanded and hidden; open state is in memory only',()=>{
  const p={hidden:true},car={textContent:'▸'},attrs={};
  const btn={setAttribute:(k,v)=>attrs[k]=v,closest:()=>({querySelector:s=>s==='.lc-tr-p'?p:car})};
  F.leapTranchesToggle('L1',btn);
  assert.strictEqual(attrs['aria-expanded'],'true');assert.strictEqual(p.hidden,false);assert.strictEqual(car.textContent,'▾');
  assert.ok(F.leapTranchesOpen.has('L1'));
  F.leapTranchesToggle('L1',btn);
  assert.strictEqual(attrs['aria-expanded'],'false');assert.strictEqual(p.hidden,true);
});

test('v473: card puts the drop-down above the metric box, directly under the header (first thing in the body); no persistence',()=>{
  const{appJs}=require('./appsrc');const js=appJs();
  const i=js.indexOf('function renderLeapCard(');const body=js.slice(i,js.indexOf('\nfunction ',i+10));
  const h=body.indexOf('const title='),b=body.indexOf('<div class="lc-body">'),f=body.indexOf('${leapFactsHtml(C)}'),r=body.indexOf('${leapRecoverHtml('),t=body.indexOf('${leapTranchesHtml(l)}');
  assert.ok(h>0&&b>h&&t>b&&f>t&&r>f,'header, then Tranches, then facts, then progress');
  assert.match(body,/<div class="lc-body">\$\{leapTranchesHtml\(l\)\}\$\{leapFactsHtml\(C\)\}/,'Tranches is the first thing in the body, straight above the metric box');
  assert.strictEqual(body.split('${leapTranchesHtml(l)}').length,2,'rendered once');
  const{appCss}=require('./appsrc');assert.match(appCss(),/\.lcw \.lc-body>\.lc-tr:first-child\+\.lc-facts\{margin-top:/,'metric box gap under the toggle is set');
  assert.match(js,/const leapTranchesOpen=new Set\(\);/);
  assert.match(js,/window\.leapTranchesToggle\s*=\s*leapTranchesToggle/,'module code: the inline onclick needs it on window');
  const tg=js.slice(js.indexOf('function leapTranchesToggle('),js.indexOf('function leapTranchesToggle(')+600);
  assert.doesNotMatch(tg,/localStorage|_saveUIState|render\(\)/);
});
