// v509: phone pull-to-refresh + automatic resume sync + the shared refreshAppData() helper.
// Pure/extracted-function tests against the live app/app.js source (no browser), plus source checks.
const test=require('node:test');const assert=require('node:assert');const fs=require('fs'),path=require('path');
const{extractFn}=require('./extract');
const APPJS=fs.readFileSync(path.join(__dirname,'..','app','app.js'),'utf8');
const CSS=fs.readFileSync(path.join(__dirname,'..','app','app.css'),'utf8');
const tick=()=>new Promise(r=>setTimeout(r,0));

// ── refreshAppData ──
function mkRefresh({demo=false,uid='u1',loadFail=false,fetching=false}={}){
  const calls=[],log=m=>calls.push(m);let gate=null;
  const env={APP_DEMO:demo,calls,_lastSyncAt:0,_refreshing:false,fetching,_optMarksAt:99,_wheelMarksAt:99,
    db:{wheels:[{id:'w1'}],trades:[{id:'t1'}],opts:[{id:'o1'}]},seenThrottles:null};
  const src=`
    let _lastSyncAt=E._lastSyncAt,_refreshing=false,fetching=E.fetching,_optMarksAt=99,_wheelMarksAt=99;
    const APP_DEMO=E.APP_DEMO;
    const _currentUid=()=>${uid===null?'null':JSON.stringify(uid)};
    const ensureFirestore=()=>{E.log('ensureFirestore');};
    const loadDBFromFirestore=async(u,o)=>{E.log('load:'+u+':'+JSON.stringify(o));if(E.gate)await E.gate;if(E.loadFail)throw new Error('Timed out waiting for your data');};
    const fetchAllQuotes=async()=>{E.seen={opt:_optMarksAt,wheel:_wheelMarksAt};E.log('quotes');};
    const fetchWheelMarks=async(f)=>{E.log('wheelMarks:'+f);};
    const render=()=>E.log('render');
    ${'async '+extractFn('_waitQuotesIdle')}
    ${'async '+extractFn('refreshAppData')}
    return{refreshAppData,get last(){return _lastSyncAt},set last(v){_lastSyncAt=v},get refreshing(){return _refreshing}};`;
  env.log=log;env.loadFail=loadFail;env.setGate=g=>{env.gate=g;};
  const api=new Function('E',src)(env);
  return{env,api,calls};
}
test('signed in: re-reads Firestore, forces quotes + marks past the 60 s throttles, renders, stamps _lastSyncAt',async()=>{
  const{env,api,calls}=mkRefresh();
  const t0=Date.now();
  const r=await api.refreshAppData({forcePrices:true,silent:true});
  assert.deepStrictEqual(calls,['ensureFirestore','load:u1:{"refresh":true}','quotes','wheelMarks:true','render']);
  assert.deepStrictEqual(env.seen,{opt:0,wheel:0});           // throttles zeroed before fetchAllQuotes
  assert.ok(api.last>=t0);assert.strictEqual(r.ok,true);assert.strictEqual(api.refreshing,false);
});
test('single flight: a second call while one is running does nothing',async()=>{
  const{env,api,calls}=mkRefresh();let release;env.setGate(new Promise(r=>{release=r;}));
  const a=api.refreshAppData({});const b=await api.refreshAppData({});
  assert.deepStrictEqual(b,{ok:false,skipped:'busy'});
  assert.strictEqual(calls.filter(c=>c.startsWith('load:')).length,1);
  release();await a;assert.strictEqual(api.refreshing,false);
  assert.strictEqual(calls.filter(c=>c.startsWith('load:')).length,1);
  await api.refreshAppData({});assert.strictEqual(calls.filter(c=>c.startsWith('load:')).length,2); // free again afterwards
});
test('Firestore failure on a refresh: no throw, data untouched, still refreshes prices, _lastSyncAt not advanced',async()=>{
  const{env,api,calls}=mkRefresh({loadFail:true});api.last=1234;
  const r=await api.refreshAppData({silent:false});
  assert.strictEqual(r.ok,false);assert.strictEqual(r.fsOk,false);
  assert.strictEqual(api.last,1234);
  assert.ok(calls.includes('quotes')&&calls.includes('wheelMarks:true'));
  assert.strictEqual(env.db.wheels.length,1);assert.strictEqual(api.refreshing,false);
});
test('APP_DEMO: no Firestore at all, quotes and marks still force-refreshed, _lastSyncAt stamped',async()=>{
  const{api,calls}=mkRefresh({demo:true,uid:null});
  const r=await api.refreshAppData({forcePrices:true});
  assert.deepStrictEqual(calls,['quotes','wheelMarks:true','render']);assert.strictEqual(r.ok,true);assert.ok(api.last>0);
});
test('signed out (not demo, no uid): nothing runs',async()=>{
  const{api,calls}=mkRefresh({uid:null});
  assert.deepStrictEqual(await api.refreshAppData({}),{ok:false,skipped:'signed-out'});assert.deepStrictEqual(calls,[]);
});
test('forcePrices:false re-reads the account only',async()=>{
  const{api,calls}=mkRefresh();await api.refreshAppData({forcePrices:false});
  assert.deepStrictEqual(calls,['ensureFirestore','load:u1:{"refresh":true}','render']);
});

// ── loadDBFromFirestore: refresh mode never wipes ──
function mkLoad(){
  const E={calls:[],fail:{}};
  const src=`
    let db={wheels:[{id:'old-w'}],trades:[{id:'old-t'}],opts:[{id:'old-o'}]};let _lastSyncAt=0,_optsLoadError='';
    const optDemo=false;let _realOpts=[];const optDemoLegs=()=>[];
    const _fsDb={};const collection=(d,a,u,name)=>name;
    const listenServer=async(name)=>{if(E.fail[name])throw new Error(name+' failed');return{docs:[{data:()=>({id:'new-'+name})}]};};
    const render=()=>E.calls.push('render');const showOnboardingIfNeeded=()=>E.calls.push('onboarding');
    ${'async '+extractFn('loadDBFromFirestore')}
    return{load:loadDBFromFirestore,get db(){return db},get last(){return _lastSyncAt}};`;
  return{E,api:new Function('E',src)(E)};
}
test('loadDBFromFirestore(refresh): wheels/trades failure throws and leaves db exactly as it was',async()=>{
  const{E,api}=mkLoad();E.fail.wheels=true;
  await assert.rejects(api.load('u',{refresh:true}),/wheels failed/);
  assert.deepStrictEqual(api.db,{wheels:[{id:'old-w'}],trades:[{id:'old-t'}],opts:[{id:'old-o'}]});
  assert.strictEqual(api.last,0);assert.deepStrictEqual(E.calls,[]);
});
test('loadDBFromFirestore(refresh): optlegs failure keeps the current legs; the boot load still clears them as before',async()=>{
  let m=mkLoad();m.E.fail.optlegs=true;await m.api.load('u',{refresh:true});
  assert.deepStrictEqual(m.api.db.opts,[{id:'old-o'}]);assert.deepStrictEqual(m.api.db.wheels,[{id:'new-wheels'}]);
  m=mkLoad();m.E.fail.optlegs=true;await m.api.load('u');
  assert.deepStrictEqual(m.api.db.opts,[]);
});
test('loadDBFromFirestore: stamps _lastSyncAt on every successful load; onboarding only on the boot load, never a refresh',async()=>{
  let m=mkLoad();const t0=Date.now();await m.api.load('u');
  assert.ok(m.api.last>=t0);assert.deepStrictEqual(m.E.calls,['render','onboarding']);
  m=mkLoad();await m.api.load('u',{refresh:true});
  assert.ok(m.api.last>=t0);assert.deepStrictEqual(m.E.calls,['render']);
});

// ── resume sync ──
const base={hidden:false,demo:false,uid:'u1',busy:false,refreshing:false,now:1e6,last:1e6-5000};
function mkResume(o){
  const E={ran:[]};
  const src=`${APPJS.match(/const RESUME_SYNC_MS=\d+;/)[0]}const document={hidden:E.hidden};const APP_DEMO=E.demo;const _currentUid=()=>E.uid;const _uiBusy=()=>E.busy;
    let _refreshing=E.refreshing,_ptrBusy=false,_lastSyncAt=E.last;const Date={now:()=>E.now};
    const refreshAppData=(a)=>{E.ran.push(a);return Promise.resolve({ok:true});};
    ${extractFn('resumeSyncDue')}\n${extractFn('onResumeSync')}\nreturn{onResumeSync,resumeSyncDue};`;
  Object.assign(E,base,o);return{E,api:new Function('E',src)(E)};
}
test('resume sync: runs silently with forced prices at >= 5 s',()=>{
  const{E,api}=mkResume({});api.onResumeSync();
  assert.deepStrictEqual(E.ran,[{forcePrices:true,silent:true}]);
});
test('resume sync: skipped when hidden, < 5 s, a modal/edit form is open, signed out, demo, or already refreshing',()=>{
  for(const o of [{hidden:true},{last:1e6-4999},{last:1e6-1},{busy:true},{uid:null},{demo:true},{refreshing:true}]){
    const{E,api}=mkResume(o);api.onResumeSync();assert.deepStrictEqual(E.ran,[],JSON.stringify(o));
  }
  const{api}=mkResume({});
  assert.strictEqual(api.resumeSyncDue({...base,last:1e6-5000}),true);assert.strictEqual(api.resumeSyncDue({...base,last:1e6-4999}),false);
  assert.strictEqual(api.resumeSyncDue({...base,last:0,now:1e6}),true); // never synced
  assert.strictEqual(api.resumeSyncDue(null),false);
});
test('visibilitychange listener calls onResumeSync only when the page is visible, after the existing portrait lock',()=>{
  const m=/document\.addEventListener\('visibilitychange',\(\)=>\{if\(!document\.hidden\)\{tryLockPhonePortrait\(\);onResumeSync\(\);\}\}\);/.exec(APPJS);
  assert.ok(m,'listener wired');
});

// ── pull-to-refresh gesture rules (v514: 8px deadzone, 1.5x vertical dominance, rubber band) ──
const G=(()=>{ // functions reference the PTR_* constants: define them first
  const src='const PTR_THRESHOLD=64,PTR_MAX=120,PTR_DEAD=8,PTR_DOM=1.5,PTR_DAMP=140;\n'+['ptrDamp','ptrCanStart','ptrMove','ptrEnd'].map(extractFn).join('\n')+'\nreturn{ptrDamp,ptrCanStart,ptrMove,ptrEnd};';
  return new Function(src)();
})();
test('constants in app.js match the harness (threshold 64, max 120, deadzone 8, dominance 1.5, damping 140)',()=>{
  assert.ok(APPJS.includes('const PTR_THRESHOLD=64,PTR_MAX=120,PTR_DEAD=8,PTR_DOM=1.5,PTR_DAMP=140,PTR_MIN_MS=350,PTR_REST=16;'));
});
const okStart={width:390,touches:1,scrollTop:0,busy:false,refreshing:false,active:true};
test('gesture: arms only on a phone, single touch, scrollTop <= 1, nothing open, not refreshing, active pane',()=>{
  assert.strictEqual(G.ptrCanStart(okStart),true);
  assert.strictEqual(G.ptrCanStart({...okStart,width:700}),true);
  assert.strictEqual(G.ptrCanStart({...okStart,scrollTop:1}),true);
  for(const o of [{width:701},{width:1280},{touches:2},{touches:0},{scrollTop:1.5},{scrollTop:2},{scrollTop:240},{busy:true},{refreshing:true},{active:false}])
    assert.strictEqual(G.ptrCanStart({...okStart,...o}),false,JSON.stringify(o));
  assert.strictEqual(G.ptrCanStart(null),false);
});
const run=(pts)=>{const st={x0:0,y0:0,mode:'wait',dist:0,ready:false};pts.forEach(([x,y])=>G.ptrMove(st,x,y));return st;};
test('gesture: waits inside the 8px deadzone; locks only when dy > 8 AND |dy| > 1.5·|dx|',()=>{
  assert.strictEqual(run([[0,8]]).mode,'wait');            // dy = 8 is still the deadzone
  assert.strictEqual(run([[0,9]]).mode,'pull');
  assert.strictEqual(run([[4,8]]).mode,'wait');
  assert.strictEqual(run([[6,10]]).mode,'pull');           // 10 > 9
  assert.strictEqual(run([[7,10]]).mode,'wait');           // 10 < 10.5, dx < 8: not decided yet
  assert.strictEqual(run([[7,10],[7,40]]).mode,'pull');    // then clearly vertical
  assert.strictEqual(run([[1,1],[2,2]]).mode,'wait');assert.strictEqual(G.ptrEnd(run([[1,1]])),'cancel');
  assert.strictEqual(run([[0,9]]).dist,G.ptrDamp(1));      // distance counts from the end of the deadzone (no jump)
});
test('gesture: horizontal (or not clearly vertical) movement aborts at once — never hijacks the carousel, even if it later drifts down',()=>{
  let st=run([[10,2]]);assert.strictEqual(st.mode,'abort');
  st=run([[8,3],[8,200],[8,400]]);assert.strictEqual(st.mode,'abort');assert.strictEqual(st.dist,0);assert.strictEqual(G.ptrEnd(st),'cancel');
  st=run([[-30,12],[-80,40]]);assert.strictEqual(st.mode,'abort');
  st=run([[8,12]]);assert.strictEqual(st.mode,'abort');     // 12 <= 1.5·8
  st=run([[20,29]]);assert.strictEqual(st.mode,'abort');    // diagonal, not dominant
  // a 270px swipe drifting 40px down (the Playwright carousel check) aborts on its first sample
  st=run([[-22.5,3.3],[-45,6.7],[-270,40]]);assert.strictEqual(st.mode,'abort');
});
test('gesture: an upward drag never starts a pull',()=>{
  assert.strictEqual(run([[0,-8]]).mode,'abort');assert.strictEqual(run([[0,-20]]).mode,'abort');
  assert.strictEqual(run([[0,-5]]).mode,'wait');
});
test('rubber band: PTR_MAX·(1−e^(−dy/140)) — zero below 0, monotonic, smooth (no clamp kink), asymptotic to 120',()=>{
  assert.strictEqual(G.ptrDamp(-10),0);assert.strictEqual(G.ptrDamp(0),0);
  let prev=0,prevSlope=Infinity;
  for(let dy=1;dy<=1200;dy++){
    const v=G.ptrDamp(dy),slope=v-prev;
    assert.ok(v>prev,'strictly increasing at '+dy);assert.ok(v<120,'below the asymptote at '+dy);
    assert.ok(slope<=prevSlope+1e-12,'resistance only grows (concave) at '+dy);
    prev=v;prevSlope=slope;
  }
  assert.ok(Math.abs(G.ptrDamp(140)-120*(1-Math.exp(-1)))<1e-9);
  assert.ok(G.ptrDamp(5000)>119.999);
  const slope0=G.ptrDamp(1)-G.ptrDamp(0);assert.ok(slope0>0.8&&slope0<0.86,'starts close to 1:1 (0.857)');
  // the threshold is crossed smoothly ~107px past the deadzone; slope there is still > 0.38 (no wall)
  const dyT=-140*Math.log(1-64/120);assert.ok(dyT>100&&dyT<112);
  assert.ok(G.ptrDamp(dyT+1)-G.ptrDamp(dyT)>0.38);
  let st=run([[0,20],[0,100]]);assert.strictEqual(st.mode,'pull');assert.strictEqual(st.ready,false);assert.strictEqual(G.ptrEnd(st),'cancel');
  st=run([[0,20],[0,120]]);assert.strictEqual(st.ready,true);assert.strictEqual(G.ptrEnd(st),'refresh');
  st=run([[0,20],[0,300],[0,60]]);assert.strictEqual(G.ptrEnd(st),'cancel'); // pulled past then back under: no refresh
});

// handlers wired to a fake pane/track: touchstart rules (modal open, scrollTop, horizontal) end to end
function mkHandlers(o={}){
  const E={shown:[],hid:0,ran:0,prevented:0,busy:!!o.busy,refreshing:!!o.refreshing};
  const pane={dataset:{pane:o.pane||'dash'},scrollTop:o.scrollTop||0};
  const track={scrollLeft:o.scrollLeft||0,clientWidth:390};
  const target={nodeType:1,parentElement:pane,scrollTop:o.innerScroll||0,closest:()=>pane};
  const src=`const PTR_THRESHOLD=64,PTR_MAX=120,PTR_DEAD=8,PTR_DOM=1.5,PTR_DAMP=140;
    const PHONE_PANES=['dash','positions','options'];const window={innerWidth:E.width||390};
    let _ptr=null,_ptrBusy=E.refreshing,_refreshing=false;const _pane={scrolling:false};
    const paneTrack=()=>E.track;const paneIndexFromScroll=(l,w)=>Math.round(l/w);const _uiBusy=()=>E.busy;
    const ptrShow=(d,s)=>E.shown.push([Math.round(d),s]);const ptrHide=()=>{E.hid++;};const ptrRun=()=>{E.ran++;};
    const ptrQueue=()=>{E.queued=(E.queued||0)+1;ptrShow(_ptr.dist,_ptr.ready?'ready':'pull');};const ptrCancelFrame=()=>{E.cancelled=(E.cancelled||0)+1;};
    ${['ptrDamp','ptrCanStart','ptrMove','ptrEnd','ptrScrollTop','ptrOnStart','ptrOnMove','ptrOnEnd','ptrOnCancel'].map(extractFn).join('\n')}
    return{ptrOnStart,ptrOnMove,ptrOnEnd,ptrOnCancel,get ptr(){return _ptr}};`;
  E.track=track;E.width=o.width;
  const api=new Function('E',src)(E);
  const ev=(pts,extra)=>({target,touches:pts.map(([x,y])=>({clientX:x,clientY:y})),cancelable:true,preventDefault(){E.prevented++;},...extra});
  return{E,api,ev,pane,track,target};
}
test('handlers: a vertical pull at scrollTop 0 shows the indicator, then Release → refresh',()=>{
  const h=mkHandlers();
  h.api.ptrOnStart(h.ev([[100,100]]));assert.ok(h.api.ptr);
  h.api.ptrOnMove(h.ev([[102,140]]));h.api.ptrOnMove(h.ev([[102,230]]));
  assert.ok(h.E.prevented>=1);
  assert.strictEqual(h.E.shown[h.E.shown.length-1][1],'ready');assert.strictEqual(h.E.shown[0][1],'pull');
  h.api.ptrOnEnd();assert.strictEqual(h.E.ran,1);assert.strictEqual(h.api.ptr,null);
});
test('handlers: released below the threshold snaps back and does not refresh',()=>{
  const h=mkHandlers();h.api.ptrOnStart(h.ev([[100,100]]));h.api.ptrOnMove(h.ev([[100,150]]));
  h.api.ptrOnEnd();assert.strictEqual(h.E.ran,0);assert.ok(h.E.hid>=1);
});
test('handlers: a horizontal swipe is aborted, never prevented, never refreshes',()=>{
  const h=mkHandlers();h.api.ptrOnStart(h.ev([[300,100]]));
  h.api.ptrOnMove(h.ev([[250,104]]));h.api.ptrOnMove(h.ev([[150,300]]));h.api.ptrOnEnd();
  assert.strictEqual(h.E.prevented,0);assert.strictEqual(h.E.ran,0);assert.strictEqual(h.E.shown.length,0);
});
test('handlers: no pull when the pane (or an inner scroller) is scrolled, a modal/edit is open, refreshing, mid-swipe, two fingers, or desktop width',()=>{
  for(const o of [{scrollTop:80},{innerScroll:30},{busy:true},{refreshing:true},{width:900}]){
    const h=mkHandlers(o);h.api.ptrOnStart(h.ev([[100,100]]));assert.strictEqual(h.api.ptr,null,JSON.stringify(o));
    h.api.ptrOnMove(h.ev([[100,300]]));assert.strictEqual(h.E.prevented,0);assert.strictEqual(h.E.shown.length,0);
  }
  let h=mkHandlers({scrollLeft:195});h.api.ptrOnStart(h.ev([[100,100]]));assert.strictEqual(h.api.ptr,null,'track mid-swipe');
  h=mkHandlers({pane:'positions',scrollLeft:0});h.api.ptrOnStart(h.ev([[100,100]]));assert.strictEqual(h.api.ptr,null,'not the active pane');
  h=mkHandlers({pane:'positions',scrollLeft:390});h.api.ptrOnStart(h.ev([[100,100]]));assert.ok(h.api.ptr,'active Wheels pane works');
  h=mkHandlers();h.api.ptrOnStart(h.ev([[100,100],[200,100]]));assert.strictEqual(h.api.ptr,null,'two fingers');
});
test('handlers: a second finger mid-pull cancels it; touchcancel hides the indicator without refreshing',()=>{
  let h=mkHandlers();h.api.ptrOnStart(h.ev([[100,100]]));h.api.ptrOnMove(h.ev([[100,160]]));
  h.api.ptrOnMove(h.ev([[100,260],[200,260]]));h.api.ptrOnEnd();assert.strictEqual(h.E.ran,0);
  h=mkHandlers();h.api.ptrOnStart(h.ev([[100,100]]));h.api.ptrOnMove(h.ev([[100,260]]));
  const hid=h.E.hid;h.api.ptrOnCancel();assert.strictEqual(h.E.ran,0);assert.ok(h.E.hid>hid);assert.strictEqual(h.api.ptr,null);
});
test('_uiBusy covers modals, overlays, fullscreen cards, open ⋯ menus, the new-wheel form and focused inputs',()=>{
  const body=APPJS.slice(APPJS.indexOf('function _uiBusy('),APPJS.indexOf('async function _waitQuotesIdle'));
  for(const needle of ["'.mb.open'","'auth-overlay'","'onboard-overlay'","'loading-overlay'","pc-lock","details.card-more[open]","#xpop.vis","_nwOpen","INPUT|TEXTAREA|SELECT"])
    assert.ok(body.includes(needle),needle);
});

// ── scoping / hygiene ──
test('pull-to-refresh CSS lives only inside @media(max-width:700px) — desktop has no #ptr rule',()=>{
  const css=CSS.replace(/\/\*[\s\S]*?\*\//g,'');
  // split into top-level blocks
  let depth=0,start=0;const blocks=[];
  for(let i=0;i<css.length;i++){const c=css[i];if(c==='{')depth++;else if(c==='}'){depth--;if(depth===0){blocks.push(css.slice(start,i+1));start=i+1;}}}
  const hits=blocks.filter(b=>/#ptr|ptr-(spin|pill|ready|busy|snap)|ptr-spin/.test(b));
  assert.ok(hits.length>=2);
  for(const b of hits){const head=b.slice(0,b.indexOf('{')).replace(/\s+/g,'');assert.ok(/^@media\(max-width:700px\)/.test(head),'outside the phone query: '+head);}
  assert.ok(/var\(--brand-orange\)/.test(hits[0])&&/border-radius:50%/.test(hits[0])); // v512: Gmail-style disc, no pill/box
  assert.ok(!/\$NaN/.test(hits.join('')));
});
test('the indicator is built from app.js (index.html untouched, x-pixel.js untouched, tab bar 4 items)',()=>{
  assert.ok(/document\.createElement\('div'\);e\.id='ptr'/.test(APPJS));
  const html=fs.readFileSync(path.join(__dirname,'..','app','index.html'),'utf8');
  assert.ok(!/id="ptr"/.test(html));
  const crypto=require('crypto');
  assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..','app','x-pixel.js'))).digest('hex'),'441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed');
  const nav=/<nav id="tabbar">([\s\S]*?)<\/nav>/.exec(html)[1];
  const vis=[...nav.matchAll(/data-view="([a-z]+)"/g)].map(m=>m[1]);
  assert.deepStrictEqual(vis,['dash','positions','options','spreads','log']); // log stays display:none on phones (app.css)
  assert.ok(/#tabbar a\.nav-item\[data-view="log"\]\{display:none\}/.test(CSS));
});
test('pull handlers are bound from the carousel track, touch-only, with a non-passive touchmove',()=>{
  assert.ok(/ptrBindTrack\(t\)/.test(APPJS));
  const b=extractFn('ptrBindTrack');
  assert.ok(/touchstart[\s\S]*passive:true/.test(b)&&/touchmove',ptrOnMove,\{passive:false\}/.test(b)&&/touchend/.test(b)&&/touchcancel/.test(b));
  assert.ok(!/ptr/.test(extractFn('paneOnScroll')));
});

// ── v512: Gmail-style (Material SwipeRefreshLayout) circular indicator ──
test('v512: indicator is a 40px white circular disc with an SVG arc + arrowhead and no pill, border or visible text',()=>{
  const el=extractFn('ptrEl');
  assert.ok(/class="ptr-disc"/.test(el)&&/<svg class="ptr-svg"/.test(el)&&/class="ptr-arc"/.test(el)&&/class="ptr-head"/.test(el));
  assert.ok(/class="ptr-sr"/.test(el),'status text kept for screen readers only');
  assert.ok(!/ptr-pill|ptr-txt|ptr-spin\b/.test(APPJS),'old pill markup/classes gone');
  assert.ok(!/ptr-pill|ptr-txt|\.ptr-spin\b/.test(CSS));
  const disc=/#ptr \.ptr-disc\{([^}]*)\}/.exec(CSS)[1];
  assert.ok(/width:40px/.test(disc)&&/height:40px/.test(disc)&&/border-radius:50%/.test(disc)&&/background:#fff/.test(disc)&&/border:0/.test(disc));
  assert.ok(/box-shadow:0 2px 6px rgba\(0,0,0,\.18\),0 1px 2px rgba\(0,0,0,\.12\)/.test(disc));
  assert.ok(/#ptr \.ptr-sr\{[^}]*clip:rect\(0 0 0 0\)/.test(CSS));
  assert.ok(/stroke-width="2.5"/.test(el)&&/stroke-linecap="round"/.test(el));
});
// ── v514: clockwise geometry, arrowhead on the leading tip, compositor-only drag ──
const GEO=new Function('const PTR_THRESHOLD=64,PTR_REST=16;const PTR_ARC=75.4;'+extractFn('ptrArrowStyle')+extractFn('ptrFrame')+'return{ptrArrowStyle,ptrFrame};')();
const HEAD=(/const PTR_HEAD='([^']+)'/.exec(APPJS)||[])[1];
const rad=d=>d*Math.PI/180;
const rotPt=([x,y],deg)=>{const c=Math.cos(rad(deg)),s=Math.sin(rad(deg)),dx=x-16,dy=y-16;return[16+dx*c-dy*s,16+dx*s+dy*c];}; // SVG rotate(+deg) about (16,16): clockwise on screen
test('v514 geometry: the arrowhead is drawn at 0° on the circle, apex one step along the CLOCKWISE tangent (+y)',()=>{
  assert.strictEqual(HEAD,'M28 20.4 L24 16 L32 16 Z');
  const pts=HEAD.match(/-?\d+(\.\d+)?/g).map(Number);const apex=[pts[0],pts[1]],b1=[pts[2],pts[3]],b2=[pts[4],pts[5]];
  const mid=[(b1[0]+b2[0])/2,(b1[1]+b2[1])/2];
  assert.deepStrictEqual(mid,[28,16]);                               // base centred on the arc at 0° (r = 12)
  assert.ok(Math.abs(Math.hypot(mid[0]-16,mid[1]-16)-12)<1e-9);
  assert.strictEqual(b1[1],16);assert.strictEqual(b2[1],16);          // base is radial (along x)
  assert.deepStrictEqual([apex[0]-mid[0],+(apex[1]-mid[1]).toFixed(6)],[0,4.4]); // clockwise tangent at 0° is (−sin0, cos0) = (0, +1)
  // markup: the arc and the tip group both live in .ptr-rot; the tip group is rotated by the sweep
  const el=extractFn('ptrEl').replace(/'\s*\+\s*'/g,'');assert.ok(/<g class="ptr-rot"><circle class="ptr-arc"[^>]*\/><g class="ptr-tip"><path class="ptr-head" d="'\+PTR_HEAD\+'" fill="currentColor"\/><\/g><\/g>/.test(el));
  assert.ok(!/<circle[^>]*transform=/.test(el),'no hidden counter-rotation on the circle');
  assert.ok(!/#ptr \.ptr-arc\{transform:rotate\(-90deg\)/.test(CSS),'v512 bug: the arc was rotated -90° in CSS but the arrowhead was not');
  const show=extractFn('ptrShow');
  assert.ok(/arc\.style\.strokeDasharray=a\.dash\+' '\+PTR_ARC/.test(show));
  assert.ok(/rot\.style\.transform=`rotate\(\$\{a\.rotate\}deg\)`/.test(show)&&/tip\.style\.transform=`rotate\(\$\{a\.sweep\}deg\)`/.test(show));
});
test('v514 geometry: across pull progress 0..1 the arc grows clockwise and the arrowhead sits on its LEADING tip pointing clockwise',()=>{
  let prevTip=-Infinity,prevRot=-Infinity,prevSweep=-Infinity;
  const pts=HEAD.match(/-?\d+(\.\d+)?/g).map(Number);
  for(let i=0;i<=100;i++){
    const a=GEO.ptrArrowStyle(64*i/100);
    assert.ok(a.rotate>=prevRot&&a.sweep>prevSweep&&a.tip>prevTip,'rotation and sweep only grow (clockwise) at '+i);
    assert.ok(Math.abs(a.tip-(a.rotate+a.sweep))<0.11);
    assert.ok(Math.abs(a.dash/75.4*360-a.sweep)<0.2,'dash length matches the sweep');
    // where the arrowhead actually lands: rotate by sweep (tip group) then by rotate (.ptr-rot)
    const M=p=>rotPt(rotPt(p,a.sweep),a.rotate);
    const apex=M([pts[0],pts[1]]),b1=M([pts[2],pts[3]]),b2=M([pts[4],pts[5]]),mid=[(b1[0]+b2[0])/2,(b1[1]+b2[1])/2];
    const tip=[16+12*Math.cos(rad(a.rotate+a.sweep)),16+12*Math.sin(rad(a.rotate+a.sweep))];
    const tail=[16+12*Math.cos(rad(a.rotate)),16+12*Math.sin(rad(a.rotate))];
    assert.ok(Math.hypot(mid[0]-tip[0],mid[1]-tip[1])<1e-6,'base centre is the leading clockwise end of the arc at '+i);
    if(a.sweep<300)assert.ok(Math.hypot(mid[0]-tail[0],mid[1]-tail[1])>2,'never on the trailing end');
    const t=a.rotate+a.sweep,tan=[-Math.sin(rad(t)),Math.cos(rad(t))]; // clockwise tangent in screen coords
    const dir=[apex[0]-mid[0],apex[1]-mid[1]],len=Math.hypot(dir[0],dir[1]);
    assert.ok(Math.abs(len-4.4)<1e-6);
    assert.ok((dir[0]*tan[0]+dir[1]*tan[1])/len>0.999999,'apex points along the clockwise tangent at '+i);
    // cross product of radius × apex direction > 0  ⇔ clockwise on a y-down screen
    const r=[mid[0]-16,mid[1]-16];assert.ok(r[0]*dir[1]-r[1]*dir[0]>0);
    prevTip=a.tip;prevRot=a.rotate;prevSweep=a.sweep;
  }
  const a0=GEO.ptrArrowStyle(0),a1=GEO.ptrArrowStyle(32),a2=GEO.ptrArrowStyle(64),a3=GEO.ptrArrowStyle(200);
  assert.strictEqual(a0.rotate,-90);assert.strictEqual(a0.opacity,0);   // starts at 12 o'clock
  assert.ok(a1.progress===0.5&&a1.rotate===45&&Math.abs(a1.opacity-0.7)<1e-9);
  assert.strictEqual(a2.rotate,180);assert.strictEqual(a2.sweep,288);assert.strictEqual(a2.tip,468);
  assert.deepStrictEqual(a3,a2,'progress capped at 1');
});
test('v514 spin: refreshing keyframes rotate clockwise (positive, increasing) and both ends of the breathing arc move clockwise',()=>{
  const rot=/@keyframes ptr-rot\{from\{transform:rotate\((-?\d+)deg\)\}to\{transform:rotate\((-?\d+)deg\)\}\}/.exec(CSS);
  assert.ok(rot&&+rot[2]-+rot[1]===360,'ptr-rot turns +360°');
  const k=/@keyframes ptr-arc\{0%\{stroke-dashoffset:([\d.]+);transform:rotate\((-?\d+)deg\)\}50%\{stroke-dashoffset:([\d.]+);transform:rotate\((-?\d+)deg\)\}100%\{stroke-dashoffset:([\d.]+);transform:rotate\((-?\d+)deg\)\}\}/.exec(CSS);
  assert.ok(k);const C=75.4,deg=v=>(C-v)/C*360; // visible sweep for a dashoffset with dasharray = C
  const f=[[+k[1],+k[2]],[+k[3],+k[4]],[+k[5],+k[6]]];
  assert.ok(f[1][1]>f[0][1]&&f[2][1]>f[1][1],'arc rotation increases (clockwise)');
  for(let i=0;i<2;i++){
    const tail=f[i+1][1]-f[i][1],head=(f[i+1][1]+deg(f[i+1][0]))-(f[i][1]+deg(f[i][0]));
    assert.ok(tail>0&&head>0,'tail and head both advance clockwise in segment '+i);
  }
  assert.ok(/#ptr\.ptr-busy \.ptr-rot\{animation:ptr-rot [^}]*linear infinite\}/.test(CSS));
  assert.ok(/#ptr\.ptr-busy \.ptr-arc\{[^}]*animation:ptr-arc [^}]*infinite\}/.test(CSS));
});
test('v514 refreshing: arrowhead hidden, disc rests 16px below the top of #content, inline drag geometry cleared so the spinner runs',()=>{
  assert.ok(/#ptr\.ptr-busy \.ptr-head\{opacity:0\}/.test(CSS));
  const f=GEO.ptrFrame(64,'refreshing');assert.deepStrictEqual([f.y,f.scale,f.opacity],[16,1,1]);
  assert.strictEqual(f.transform,'translate3d(0,16px,0) scale(1)');
  assert.deepStrictEqual(GEO.ptrFrame(0,'error'),f);
  const show=extractFn('ptrShow');
  assert.ok(/if\(busy\)\{arc\.style\.strokeDasharray='';rot\.style\.transform='';tip\.style\.transform='';\}/.test(show));
  assert.ok(/classList\.toggle\('ptr-busy',busy\)/.test(show));
});
test('v514 drag: compositor-only translate3d/opacity, transitions OFF while dragging, back ON for the snap / shrink-out',()=>{
  const p0=GEO.ptrFrame(0,'pull'),p1=GEO.ptrFrame(32,'pull'),p2=GEO.ptrFrame(64,'ready'),p3=GEO.ptrFrame(76,'ready');
  assert.strictEqual(p0.transform,'translate3d(0,-40px,0) scale(1)');assert.strictEqual(p0.opacity,0);
  assert.strictEqual(p1.y,-8);assert.ok(/^translate3d\(0,-8px,0\) scale\(1\)$/.test(p1.transform));
  assert.strictEqual(p2.scale,1);assert.strictEqual(p3.scale,1.08);       // armed: grows smoothly over 12px (no pop)
  assert.ok(GEO.ptrFrame(70,'ready').scale>1&&GEO.ptrFrame(70,'ready').scale<1.08);
  const show=extractFn('ptrShow');
  assert.ok(/disc\.style\.transform=f\.transform;disc\.style\.opacity=String\(f\.opacity\)/.test(show));
  assert.ok(/classList\.toggle\('ptr-dragging',drag\);e\.classList\.toggle\('ptr-snap',busy\)/.test(show));
  assert.ok(!/style\.top=/.test(show.replace(/if\(e\.hidden\)\{[\s\S]*?e\.hidden=false;\s*\}/,'')),'top is only set when the indicator first appears');
  assert.ok(!/setProperty\('--ptr-y'/.test(APPJS)&&!/--ptr-y/.test(CSS),'no custom-property/calc transform');
  assert.ok(/#ptr\.ptr-dragging \.ptr-disc,#ptr\.ptr-dragging \.ptr-svg,#ptr\.ptr-dragging \.ptr-svg \*\{transition:none!important\}/.test(CSS));
  assert.ok(/#ptr\.ptr-snap \.ptr-disc\{transition:transform \.24s cubic-bezier\(\.4,0,\.2,1\),opacity \.2s ease\}/.test(CSS));
  const disc=/#ptr \.ptr-disc\{([^}]*)\}/.exec(CSS)[1];
  assert.ok(/transform:translate3d\(0,-40px,0\)/.test(disc)&&/will-change:transform,opacity/.test(disc)&&!/transition/.test(disc));
  assert.ok(!/#ptr \.ptr-arc\{[^}]*transition/.test(CSS),'no dash transition lagging the finger');
  const hide=extractFn('ptrHide');
  assert.ok(/classList\.remove\('ptr-dragging','ptr-ready'\);e\.classList\.add\('ptr-done','ptr-snap'\)/.test(hide));
  assert.ok(/translate3d\(0,\$\{y\}px,0\) scale\(0\.35\)/.test(hide)&&/disc\.style\.opacity='0'/.test(hide));
  assert.ok(/ptrCancelFrame\(\)/.test(hide)&&/ptrCancelFrame\(\)/.test(extractFn('ptrRun')));
});
test('v514 rAF batching: touchmove only queues one paint per frame; touchend/cancel cancel the pending frame',()=>{
  const q=extractFn('ptrQueue');
  assert.ok(/if\(_ptrRaf\)return;/.test(q)&&/requestAnimationFrame\(run\)/.test(q));
  assert.ok(/if\(_ptr&&_ptr\.mode==='pull'\)ptrShow\(_ptr\.dist,_ptr\.ready\?'ready':'pull'\)/.test(q));
  assert.ok(/cancelAnimationFrame\(_ptrRaf\)/.test(extractFn('ptrCancelFrame')));
  const mv=extractFn('ptrOnMove');assert.ok(/e\.preventDefault\(\);\s*ptrQueue\(\);/.test(mv)&&!/ptrShow\(/.test(mv));
  assert.ok(/ptrCancelFrame\(\)/.test(extractFn('ptrOnEnd'))&&/ptrCancelFrame\(\)/.test(extractFn('ptrOnCancel')));
  // live: rapid moves inside one frame coalesce into a single ptrShow
  const E={shown:[]};let cb=null;
  const f=new Function('E',`let _ptr={mode:'pull',dist:40,ready:false},_ptrRaf=0;const requestAnimationFrame=fn=>{E.cb=fn;return 7;};const cancelAnimationFrame=()=>{E.cancel=1;};
    const ptrShow=(d,s)=>E.shown.push([d,s]);${q}\n${extractFn('ptrCancelFrame')}\nreturn{ptrQueue,ptrCancelFrame,set(d){_ptr.dist=d;},get raf(){return _ptrRaf}};`)(E);
  f.ptrQueue();f.set(50);f.ptrQueue();f.set(60);f.ptrQueue();
  assert.strictEqual(E.shown.length,0);E.cb();assert.deepStrictEqual(E.shown,[[60,'pull']]);assert.strictEqual(f.raf,0);
  f.ptrQueue();f.ptrCancelFrame();assert.strictEqual(E.cancel,1);assert.strictEqual(f.raf,0);
});
test('v514 native overscroll isolation: panes contain vertical overscroll on phones (no native pull-to-refresh fighting the custom one)',()=>{
  assert.ok(/@media\(max-width:700px\)\{\s*#track>\.pane\{overscroll-behavior-y:contain\}/.test(CSS));
  assert.ok(/html,body\{height:100%;overflow:hidden;overscroll-behavior:none\}/.test(CSS));
});
test('v512/v514: dismissal shrinks out (scale .35 + fade); a Firestore error never turns the disc into a text box',()=>{
  const run=extractFn('ptrRun'),hide=extractFn('ptrHide');
  assert.ok(/ptrShow\(PTR_THRESHOLD,'error'\)/.test(run)&&/ptrHide\(\)/.test(run));
  assert.ok(/sr\.textContent!==txt\)sr\.textContent=txt/.test(extractFn('ptrShow')));
  assert.ok(!/ptr-txt|ptr-pill/.test(extractFn('ptrShow')+hide+run));
});
