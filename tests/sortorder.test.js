// v516: card sort comparators (Recent by latest action, ties stable) + Manual drag-reorder persistence.
const test=require('node:test');const assert=require('node:assert');const fs=require('fs'),path=require('path');
const{extractFn}=require('./extract');
const APPJS=fs.readFileSync(path.join(__dirname,'..','app','app.js'),'utf8');
const CSS=fs.readFileSync(path.join(__dirname,'..','app','app.css'),'utf8');
const NAMES=['sortKeyNum','isoDay','cardName','manualBase','wheelLatestAction','leapLatestAction','_cmpRecent','_finite','sortWheelsBy','sortLeapsBy','applyManualOrder','renumberCards'];
const H=new Function(NAMES.map(extractFn).join('\n')+'\nreturn{'+NAMES.join(',')+'};')();
const ids=l=>l.map(x=>x.id);
const W=(id,tk,so,extra)=>({id,ticker:tk,sortOrder:so,status:'open',createdAt:'2026-01-01',...extra});
const T=(wheelId,entered,extra)=>({id:wheelId+entered+(extra&&extra.action||''),wheelId,entered,createdAt:entered+'T15:00:00.000Z',action:'CSP',...extra});
const TODAY='2026-12-15';

test('Recent (wheels): newest trade on the wheel first — rolls and closes count, not just the opening trade',()=>{
  const wheels=[W('a','AAA',1),W('b','BBB',2),W('c','CCC',3)];
  const trades=[T('a','2026-12-01'),T('a','2026-12-14',{action:'BTC'}),   // a: closed/rolled on the 14th
                T('b','2026-12-10'),T('c','2026-12-05'),T('c','2026-12-12',{action:'STO',rollId:'r1'})];
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'recent',{trades,today:TODAY})),['a','c','b']);
});
test('Recent (wheels): createdAt counts when later than the entered date; an expired-worthless leg counts on its expiry day',()=>{
  const wheels=[W('a','AAA',1),W('b','BBB',2),W('c','CCC',3)];
  const trades=[T('a','2026-11-01',{createdAt:'2026-12-14T09:00:00.000Z'}), // back-dated fill logged on the 14th
                T('b','2026-12-10'),
                T('c','2026-11-20',{expiredWorthless:true,expiry:'2026-12-12'})];
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'recent',{trades,today:TODAY})),['a','c','b']);
  // a future expiry is not an action yet
  const t2=[T('b','2026-12-10'),T('c','2026-11-20',{expiredWorthless:true,expiry:'2027-01-16'})];
  assert.deepStrictEqual(ids(H.sortWheelsBy([W('b','BBB',1),W('c','CCC',2)],'recent',{trades:t2,today:TODAY})),['b','c']);
});
test('Recent: same day → later createdAt time first; still tied → manual order (stable, load-order independent)',()=>{
  const wheels=[W('a','AAA',1),W('b','BBB',2),W('c','CCC',3),W('d','DDD',4)];
  const trades=[T('a','2026-12-10',{createdAt:'2026-12-10T09:00:00.000Z'}),T('b','2026-12-10',{createdAt:'2026-12-10T16:00:00.000Z'}),
                T('c','2026-12-10',{createdAt:'2026-12-10T09:00:00.000Z'}),T('d','2026-12-01')];
  const want=['b','a','c','d'];
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'recent',{trades,today:TODAY})),want);
  for(let i=0;i<20;i++){const sh=wheels.slice().sort(()=>Math.random()-.5);assert.deepStrictEqual(ids(H.sortWheelsBy(sh,'recent',{trades,today:TODAY})),want);}
  // sorting twice (re-render) never changes anything
  const once=H.sortWheelsBy(wheels,'recent',{trades,today:TODAY});assert.deepStrictEqual(ids(H.sortWheelsBy(once,'recent',{trades,today:TODAY})),want);
});
test('Recent: wheels with no trades fall back to their own createdAt; malformed dates never throw',()=>{
  const wheels=[W('a','AAA',1,{createdAt:'2026-12-14'}),W('b','BBB',2,{createdAt:'2026-12-01'}),W('c','CCC',3)];
  const trades=[{id:'x',wheelId:'c',entered:undefined},{id:'y',wheelId:'c',entered:'garbage',createdAt:{seconds:1}},T('c','2026-12-10')];
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'recent',{trades,today:TODAY})),['a','c','b']);
});
test('A–Z, P/L and Expiry sort correctly, handle missing values, and break ties by manual order',()=>{
  const wheels=[W('a','MSFT',3),W('b','aapl',1),W('c','SOFI',2),W('d','SOFI',4),W('e','KO',5)];
  assert.deepStrictEqual(H.sortWheelsBy(wheels,'ticker',{}).map(w=>w.ticker),['aapl','KO','MSFT','SOFI','SOFI']);
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'ticker',{})).slice(3),['c','d']);           // same ticker → manual order
  const pnl={a:100,b:-50,c:100,d:NaN,e:undefined};
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'pnl',{pnl:w=>pnl[w.id]})),['c','a','b','d','e']); // highest first, ties by manual (c before a), bad values last in manual order
  const dte={a:30,b:9999,c:5,d:5,e:12};
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'dte',{dte:w=>dte[w.id]})),['c','d','e','a','b']);
  assert.deepStrictEqual(ids(H.sortWheelsBy(wheels,'manual',{})),['b','c','a','d','e']);
});
test('Manual order: sortOrder 0 is a real position (the old `||99` sent it to the bottom); blanks/duplicates are deterministic',()=>{
  const wheels=[W('a','AAA',0),W('b','BBB',1),W('c','CCC',undefined),W('d','DDD',1)];
  assert.deepStrictEqual(ids(H.manualBase(wheels)),['a','b','d','c']);
  assert.deepStrictEqual(ids(H.manualBase(wheels.slice().reverse())),['a','b','d','c']);
});
test('every sort comparator in the app uses the shared helpers (no raw `sortOrder||99` card sort in renderPositions / renderOptions)',()=>{
  const rp=extractFn('renderPositions'),ro=extractFn('renderOptions');
  assert.ok(/sortWheelsBy\(wheels,posSortBy,/.test(rp));
  assert.ok(!/posSortBy==='recent'/.test(rp)&&!/sortOrder\|\|99/.test(rp));
  assert.ok(/sortLeapsBy\(shown,leapSortBy,/.test(ro)&&!/leaps\.indexOf\(a\)/.test(ro));
});
test('LEAPs Recent: latest of the LEAP and every short call sold against it (open, buyback, expiry); newest first, ties stable',()=>{
  const L=(id,und,so,extra)=>({id,underlying:und,sortOrder:so,side:'long',type:'C',status:'open',entryDate:'2026-06-01',expiry:'2027-06-18',...extra});
  const leaps=[L('l1','AAPL',1),L('l2','MSFT',2),L('l3','TSLA',3,{status:'closed',closeDate:'2026-12-08'}),L('l4','META',4,{lots:[{type:'buy',date:'2026-12-11'}]})];
  const shorts=[{id:'s1',parentLeapId:'l1',side:'short',entryDate:'2026-12-12',status:'open'},
                {id:'s2',parentLeapId:'l2',side:'short',entryDate:'2026-11-01',status:'closed',closeDate:'2026-12-13'}];
  assert.deepStrictEqual(ids(H.sortLeapsBy(leaps,'recent',{shorts,today:TODAY})),['l2','l1','l4','l3']);
  // an old LEAP with no later activity falls back to its own entry date; equal days keep manual order
  const eq=[L('x','A',2),L('y','B',1)];assert.deepStrictEqual(ids(H.sortLeapsBy(eq,'recent',{shorts:[],today:TODAY})),['y','x']);
  // a short call's future expiry is not an action
  const fut=[{id:'sf',parentLeapId:'l1',side:'short',entryDate:'2026-12-01',status:'open',closeDate:'2027-01-01'}];
  assert.deepStrictEqual(ids(H.sortLeapsBy([L('l1','AAPL',1),L('l2','MSFT',2,{entryDate:'2026-12-05'})],'recent',{shorts:fut,today:TODAY})),['l2','l1']);
});
test('LEAPs P/L never receives NaN from -Infinity − -Infinity (unmarked open LEAPs sink in a stable order); Expiry and A–Z handle blanks',()=>{
  const L=(id,und,so,exp)=>({id,underlying:und,sortOrder:so,expiry:exp});
  const leaps=[L('a','AAA',1,'2027-01-15'),L('b','BBB',2,''),L('c','CCC',3,'2026-12-18'),L('d','DDD',4,'2027-06-18')];
  const pnl={a:-Infinity,b:-Infinity,c:50,d:900};
  assert.deepStrictEqual(ids(H.sortLeapsBy(leaps,'pnl',{pnl:l=>pnl[l.id]})),['d','c','a','b']);
  assert.deepStrictEqual(ids(H.sortLeapsBy(leaps,'dte',{})),['c','a','d','b']);
  assert.deepStrictEqual(ids(H.sortLeapsBy(leaps,'ticker',{})),['a','b','c','d']);
});
// ── Manual reorder ──
test('applyManualOrder: moves within the visible cards; hidden/closed cards keep their slots',()=>{
  const all=['a','b','c','d','e'].map((id,i)=>W(id,id.toUpperCase(),i+1));
  assert.deepStrictEqual(ids(H.applyManualOrder(all,['a','b','c','d','e'],'a',2)),['b','c','a','d','e']);
  assert.deepStrictEqual(ids(H.applyManualOrder(all,['a','b','c','d','e'],'e',0)),['e','a','b','c','d']);
  // b and d are hidden: moving c above a leaves b (slot 2) and d (slot 4) where they were
  assert.deepStrictEqual(ids(H.applyManualOrder(all,['a','c','e'],'c',0)),['c','b','a','d','e']);
  assert.deepStrictEqual(ids(H.applyManualOrder(all,['a','c','e'],'a',99)),['c','b','e','d','a']);
  assert.deepStrictEqual(ids(H.applyManualOrder(all,['a','c','e'],'zzz',1)),ids(all));
});
function env(kind){
  const saved=[];const db={wheels:[W('a','AAA',0),W('b','BBB',1),W('c','CCC',1),W('d','DDD',undefined),W('e','EEE',9)],trades:[],
    opts:['x','y','z'].map((id,i)=>({id,groupId:id,underlying:id.toUpperCase(),side:'long',type:'C',status:'open',expiry:'2027-06-18'}))};
  db.wheels[4].status='closed';
  const f=new Function('db','saved','state',NAMES.concat(['_rdList','_rdVisibleIds','commitManualOrder','splitLeapLegs','moveCard']).map(extractFn).join('\n')+
    `const _saveWheel=w=>saved.push(['w',w.id,w.sortOrder]);const _saveOpt=l=>saved.push(['o',l.id,l.sortOrder]);const render=()=>{};
     const hidden=new Set(),hiddenLeaps=new Set();let showHidden=false,showClosed=false,showClosedLeaps=false,showHiddenLeaps=false,posSortBy='ticker',leapSortBy='dte';
     const localStorage={setItem(k,v){state[k]=v;}};
     return{commitManualOrder,moveCard,_rdVisibleIds};`);
  return{db,saved,state:{},...(()=>{const st={};const api=f(db,saved,st);return{api,st};})()};
}
test('commitManualOrder (wheels): renumbers 1..n, saves only the cards whose number changed, hidden/closed keep their slot, survives a reload',()=>{
  const E=env();const vis=E.api._rdVisibleIds('wheel');assert.deepStrictEqual(vis,['a','b','c','d']);   // e is closed → not shown
  const n=E.api.commitManualOrder('wheel','d',0);                                                         // drag D to the top
  assert.deepStrictEqual(ids(E.db.wheels.slice().sort((a,b)=>a.sortOrder-b.sortOrder)),['d','a','b','e','c']);   // closed e keeps its own slot between b and c
  assert.deepStrictEqual(E.db.wheels.map(w=>w.sortOrder),[2,3,5,1,4]);
  assert.strictEqual(n,E.saved.length);assert.ok(E.saved.every(s=>s[0]==='w'));
  assert.strictEqual(new Set(E.db.wheels.map(w=>w.sortOrder)).size,5,'all sortOrder values unique');
  assert.deepStrictEqual(E.saved.map(s=>s[1]).sort(),['a','b','c','d','e'],'every card whose number changed is saved');
  // reload: what was saved is exactly what loads back, in any load order
  const reloaded=JSON.parse(JSON.stringify(E.db.wheels)).reverse();
  assert.deepStrictEqual(ids(H.sortWheelsBy(reloaded,'manual',{})),['d','a','b','e','c']);
  // dropping where it already is writes nothing
  E.saved.length=0;E.api.commitManualOrder('wheel','d',0);assert.strictEqual(E.saved.length,0);
});
test('commitManualOrder (LEAPs): stored as sortOrder on the leg and persisted through _saveOpt',()=>{
  const E=env();E.api.commitManualOrder('leap','z',0);
  assert.deepStrictEqual(E.db.opts.map(o=>[o.id,o.sortOrder]),[['x',2],['y',3],['z',1]]);
  assert.ok(E.saved.length===3&&E.saved.every(s=>s[0]==='o'));
  assert.deepStrictEqual(ids(H.sortLeapsBy(JSON.parse(JSON.stringify(E.db.opts)),'manual',{})),['z','x','y']);
});
test('moveCard (arrow buttons / keyboard) switches to Manual, moves one slot among the visible cards and is a no-op at the ends',()=>{
  const E=env();E.api.moveCard('wheel','b',-1);
  assert.strictEqual(E.st['wh-posSortBy'],'manual');
  assert.deepStrictEqual(ids(H.manualBase(E.db.wheels)),['b','a','c','e','d']);
  E.saved.length=0;E.api.moveCard('wheel','b',-1);assert.strictEqual(E.saved.length,0);
  E.api.moveCard('leap','x',1);assert.strictEqual(E.st['wh-leapSortBy'],'manual');assert.deepStrictEqual(ids(H.manualBase(E.db.opts)),['y','x','z']);
});
test('drag UI: handle only in Manual mode, touch-action:none, on wheel (full + minimised) and LEAP headers; pull-to-refresh and background renders stand down',()=>{
  const hh=extractFn('rdHandleHtml');
  assert.ok(/\(kind==='leap'\?leapSortBy:posSortBy\)!=='manual'\)return''/.test(hh)&&/class="rd-handle"/.test(hh)&&/aria-label="Drag to reorder/.test(hh));
  assert.ok((APPJS.match(/rdHandleHtml\('wheel',wheel\.id\)/g)||[]).length===2&&(APPJS.match(/rdHandleHtml\('leap',l\.id\)/g)||[]).length===2);
  const css=/\.rd-handle\{([^}]*)\}/.exec(CSS)[1];
  assert.ok(/touch-action:none/.test(css)&&/cursor:grab/.test(css));
  assert.ok(/@media\(max-width:700px\)\{\.rd-handle\{width:32px;height:44px/.test(CSS),'44px touch target on phones');
  assert.ok(/rh\.classList\.contains\('rd-handle'\)\)return;/.test(extractFn('ptrOnStart')),'PTR ignores touches that start on a handle');
  assert.ok(/typeof _rd!=='undefined'&&_rd\)return true/.test(extractFn('_uiBusy')),'no refresh/render mid-drag');
  assert.ok(/addEventListener\('pointerdown',rdOnDown\)/.test(APPJS)&&/setPointerCapture/.test(extractFn('rdOnDown')));
  assert.ok(/rdLayout\(\);const kind=d\.kind/.test(extractFn('rdOnUp'))&&/commitManualOrder\(kind,id,to\)/.test(extractFn('rdOnUp')));
  assert.ok(/rdCleanup/.test(extractFn('rdOnCancel')));
  assert.ok(/ArrowUp/.test(extractFn('rdOnKey'))&&/ArrowDown/.test(extractFn('rdOnKey')));
  assert.ok(!/\.tabbar|#tabbar/.test(hh),'tab bar untouched');
});
