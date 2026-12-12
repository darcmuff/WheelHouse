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
const base={hidden:false,demo:false,uid:'u1',busy:false,refreshing:false,now:1e6,last:1e6-90000};
function mkResume(o){
  const E={ran:[]};
  const src=`const RESUME_SYNC_MS=90000;const document={hidden:E.hidden};const APP_DEMO=E.demo;const _currentUid=()=>E.uid;const _uiBusy=()=>E.busy;
    let _refreshing=E.refreshing,_ptrBusy=false,_lastSyncAt=E.last;const Date={now:()=>E.now};
    const refreshAppData=(a)=>{E.ran.push(a);return Promise.resolve({ok:true});};
    ${extractFn('resumeSyncDue')}\n${extractFn('onResumeSync')}\nreturn{onResumeSync,resumeSyncDue};`;
  Object.assign(E,base,o);return{E,api:new Function('E',src)(E)};
}
test('resume sync: runs silently with forced prices at >= 90 s',()=>{
  const{E,api}=mkResume({});api.onResumeSync();
  assert.deepStrictEqual(E.ran,[{forcePrices:true,silent:true}]);
});
test('resume sync: skipped when hidden, < 90 s, a modal/edit form is open, signed out, demo, or already refreshing',()=>{
  for(const o of [{hidden:true},{last:1e6-89999},{last:1e6-5000},{busy:true},{uid:null},{demo:true},{refreshing:true}]){
    const{E,api}=mkResume(o);api.onResumeSync();assert.deepStrictEqual(E.ran,[],JSON.stringify(o));
  }
  const{api}=mkResume({});
  assert.strictEqual(api.resumeSyncDue({...base,last:1e6-90000}),true);assert.strictEqual(api.resumeSyncDue({...base,last:1e6-89999}),false);
  assert.strictEqual(api.resumeSyncDue({...base,last:0,now:1e6}),true); // never synced
  assert.strictEqual(api.resumeSyncDue(null),false);
});
test('visibilitychange listener calls onResumeSync only when the page is visible, after the existing portrait lock',()=>{
  const m=/document\.addEventListener\('visibilitychange',\(\)=>\{if\(!document\.hidden\)\{tryLockPhonePortrait\(\);onResumeSync\(\);\}\}\);/.exec(APPJS);
  assert.ok(m,'listener wired');
});

// ── pull-to-refresh gesture rules ──
const G=(()=>{ // functions reference the PTR_* constants: define them first
  const src='const PTR_THRESHOLD=64,PTR_MAX=96,PTR_DEAD=3;\n'+['ptrPull','ptrCanStart','ptrMove','ptrEnd'].map(extractFn).join('\n')+'\nreturn{ptrPull,ptrCanStart,ptrMove,ptrEnd};';
  return new Function(src)();
})();
const okStart={width:390,touches:1,scrollTop:0,busy:false,refreshing:false,active:true};
test('gesture: starts only on a phone, single touch, scrollTop <= 0, nothing open, not refreshing, active pane',()=>{
  assert.strictEqual(G.ptrCanStart(okStart),true);
  assert.strictEqual(G.ptrCanStart({...okStart,width:700}),true);
  for(const o of [{width:701},{width:1280},{touches:2},{touches:0},{scrollTop:1},{scrollTop:240},{busy:true},{refreshing:true},{active:false}])
    assert.strictEqual(G.ptrCanStart({...okStart,...o}),false,JSON.stringify(o));
  assert.strictEqual(G.ptrCanStart(null),false);
});
const run=(pts)=>{const st={x0:0,y0:0,mode:'wait',dist:0,ready:false};pts.forEach(([x,y])=>G.ptrMove(st,x,y));return st;};
test('gesture: a horizontal-leaning swipe aborts at once (carousel untouched), even if it later drifts down',()=>{
  let st=run([[10,2]]);assert.strictEqual(st.mode,'abort');
  st=run([[8,3],[8,200],[8,400]]);assert.strictEqual(st.mode,'abort');assert.strictEqual(st.dist,0);assert.strictEqual(G.ptrEnd(st),'cancel');
  st=run([[-30,12],[-80,40]]);assert.strictEqual(st.mode,'abort');
});
test('gesture: an upward drag or a tiny jitter never starts a pull',()=>{
  assert.strictEqual(run([[0,-20]]).mode,'abort');
  assert.strictEqual(run([[1,1],[2,2]]).mode,'wait');assert.strictEqual(G.ptrEnd(run([[1,1]])),'cancel');
});
test('gesture: downward pull is damped, capped, and triggers only past the 64 px threshold',()=>{
  assert.strictEqual(G.ptrPull(-10),0);assert.strictEqual(G.ptrPull(0),0);
  assert.strictEqual(G.ptrPull(50),35);assert.strictEqual(G.ptrPull(1000),96);
  let st=run([[0,20],[0,60]]);assert.strictEqual(st.mode,'pull');assert.strictEqual(st.ready,false);assert.strictEqual(G.ptrEnd(st),'cancel'); // 42 px
  st=run([[0,20],[0,91]]);assert.strictEqual(st.ready,false);                // 49.7 px
  st=run([[0,20],[0,92],[0,100]]);assert.strictEqual(st.ready,true);assert.strictEqual(G.ptrEnd(st),'refresh'); // 70 px
  st=run([[0,20],[0,200],[0,70]]);assert.strictEqual(G.ptrEnd(st),'cancel'); // pulled past then back under: no refresh
});

// handlers wired to a fake pane/track: touchstart rules (modal open, scrollTop, horizontal) end to end
function mkHandlers(o={}){
  const E={shown:[],hid:0,ran:0,prevented:0,busy:!!o.busy,refreshing:!!o.refreshing};
  const pane={dataset:{pane:o.pane||'dash'},scrollTop:o.scrollTop||0};
  const track={scrollLeft:o.scrollLeft||0,clientWidth:390};
  const target={nodeType:1,parentElement:pane,scrollTop:o.innerScroll||0,closest:()=>pane};
  const src=`const PTR_THRESHOLD=64,PTR_MAX=96,PTR_DEAD=3;
    const PHONE_PANES=['dash','positions','options'];const window={innerWidth:E.width||390};
    let _ptr=null,_ptrBusy=E.refreshing,_refreshing=false;const _pane={scrolling:false};
    const paneTrack=()=>E.track;const paneIndexFromScroll=(l,w)=>Math.round(l/w);const _uiBusy=()=>E.busy;
    const ptrShow=(d,s)=>E.shown.push([Math.round(d),s]);const ptrHide=()=>{E.hid++;};const ptrRun=()=>{E.ran++;};
    ${['ptrPull','ptrCanStart','ptrMove','ptrEnd','ptrScrollTop','ptrOnStart','ptrOnMove','ptrOnEnd','ptrOnCancel'].map(extractFn).join('\n')}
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
test('the indicator is built from app.js (index.html untouched, x-pixel.js untouched, tab bar still 3 items)',()=>{
  assert.ok(/document\.createElement\('div'\);e\.id='ptr'/.test(APPJS));
  const html=fs.readFileSync(path.join(__dirname,'..','app','index.html'),'utf8');
  assert.ok(!/id="ptr"/.test(html));
  const crypto=require('crypto');
  assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(path.join(__dirname,'..','app','x-pixel.js'))).digest('hex'),'441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed');
  const nav=/<nav id="tabbar">([\s\S]*?)<\/nav>/.exec(html)[1];
  const vis=[...nav.matchAll(/data-view="([a-z]+)"/g)].map(m=>m[1]);
  assert.deepStrictEqual(vis,['dash','positions','options','log']); // log stays display:none on phones (app.css)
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
test('v512: pull progress grows the arc, rotates up to 270°, fades in; armed state scales up',()=>{
  const f=new Function('const PTR_THRESHOLD=64;const PTR_ARC=75.4;'+extractFn('ptrArrowStyle')+'return ptrArrowStyle;')();
  const a0=f(0),a1=f(32),a2=f(64),a3=f(96);
  assert.strictEqual(a0.progress,0);assert.strictEqual(a0.opacity,0);assert.strictEqual(a0.rotate,0);
  assert.ok(a1.progress===0.5&&a1.rotate===135&&Math.abs(a1.opacity-0.7)<1e-9);
  assert.ok(a1.dashoffset<a0.dashoffset,'arc grows as you pull');
  assert.strictEqual(a2.progress,1);assert.strictEqual(a2.rotate,270);assert.strictEqual(a2.opacity,1);
  assert.deepStrictEqual(a3,a2,'progress capped at 1');
  assert.ok(a2.tip>a0.tip&&a2.tip<360);
  const show=extractFn('ptrShow');
  assert.ok(/strokeDashoffset=String\(a\.dashoffset\)/.test(show)&&/rotate\(\$\{a\.rotate\}deg\)/.test(show));
  assert.ok(/e\.style\.opacity=state==='pull'\?String\(a\.opacity\):'1'/.test(show));
  assert.ok(/#ptr\.ptr-ready \.ptr-disc\{transform:translateY\(calc\(var\(--ptr-y,0px\) - 40px\)\) scale\(1\.08\)\}/.test(CSS));
});
test('v512: refreshing settles ~16px below the top and spins (rotating + breathing arc, arrowhead hidden)',()=>{
  assert.ok(/busy\?'56px'/.test(extractFn('ptrShow'))); // 56 - 40 = 16px
  assert.ok(/#ptr\.ptr-busy \.ptr-head\{opacity:0\}/.test(CSS));
  assert.ok(/#ptr\.ptr-busy \.ptr-rot\{animation:ptr-rot [^}]*infinite\}/.test(CSS));
  assert.ok(/#ptr\.ptr-busy \.ptr-arc\{[^}]*animation:ptr-arc [^}]*infinite\}/.test(CSS));
  assert.ok(/@keyframes ptr-arc\{/.test(CSS)&&/@keyframes ptr-rot\{to\{transform:rotate\(360deg\)\}\}/.test(CSS));
});
test('v512: dismissal shrinks out (scale .35 + fade); a Firestore error never turns the disc into a text box',()=>{
  const hide=extractFn('ptrHide');
  assert.ok(/classList\.add\('ptr-done','ptr-snap'\)/.test(hide));
  assert.ok(/#ptr\.ptr-done \.ptr-disc\{transform:translateY\(calc\(var\(--ptr-y,0px\) - 40px\)\) scale\(0\.35\);opacity:0\}/.test(CSS));
  const run=extractFn('ptrRun');
  assert.ok(/ptrShow\(56,'error'\)/.test(run)&&/ptrHide\(\)/.test(run));
  assert.ok(/querySelector\('\.ptr-sr'\)\.textContent=/.test(extractFn('ptrShow')));
  assert.ok(!/ptr-txt|ptr-pill/.test(extractFn('ptrShow')+hide+run));
});
