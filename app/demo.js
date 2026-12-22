// OpTrack demo mode (/demo). Loaded first by index.html; does nothing anywhere else.
// In demo: no sign-in, no Firestore. Trades live in this browser only under the 'optrack-demo:' localStorage prefix,
// which can never mix with a real account. Prices are made up here, so no quote API is called.
(function(){
  var path=location.pathname.replace(/\/+$/,'');
  if(path!=='/demo')return;
  var PREFIX='optrack-demo:',DATA_KEY='data-v1';

  // 1. Separate storage: every localStorage key the app uses gets the demo prefix (UI prefs too).
  var S=Storage.prototype,gi=S.getItem,si=S.setItem,ri=S.removeItem;
  var isLS=function(o){try{return o===window.localStorage;}catch(e){return false;}};
  S.getItem=function(k){return gi.call(this,isLS(this)?PREFIX+k:k);};
  S.setItem=function(k,v){return si.call(this,isLS(this)?PREFIX+k:k,v);};
  S.removeItem=function(k){return ri.call(this,isLS(this)?PREFIX+k:k);};

  // 2. Made-up prices. Option prices from a simple Black-Scholes so marks, profit and greeks behave like the real thing.
  var SPOT={KO:69.80,AMD:158.40,SOFI:16.40,AAPL:238.20,MSFT:452.00,NVDA:176.50,PEP:145.20,INTC:24.80,META:612.40};
  var IV={KO:0.18,AMD:0.45,SOFI:0.55,AAPL:0.27,MSFT:0.25,NVDA:0.50,PEP:0.22,INTC:0.42,META:0.32};
  function N(x){var t=1/(1+0.2316419*Math.abs(x)),d=0.3989423*Math.exp(-x*x/2),p=d*t*(0.3193815+t*(-0.3565638+t*(1.781478+t*(-1.821256+t*1.330274))));return x>0?1-p:p;}
  function bs(S0,K,T,v,call){var r=0.04;T=Math.max(T,1/365);var d1=(Math.log(S0/K)+(r+v*v/2)*T)/(v*Math.sqrt(T)),d2=d1-v*Math.sqrt(T);
    var price=call?S0*N(d1)-K*Math.exp(-r*T)*N(d2):K*Math.exp(-r*T)*N(-d2)-S0*N(-d1);
    var pdf=Math.exp(-d1*d1/2)/Math.sqrt(2*Math.PI);
    return{price:Math.max(0.01,price),delta:call?N(d1):N(d1)-1,gamma:pdf/(S0*v*Math.sqrt(T))};}
  function parseOcc(c){var m=/^([A-Z.]+)(\d{2})(\d{2})(\d{2})([CP])(\d{8})$/.exec(c);if(!m)return null;
    return{u:m[1],exp:new Date(Date.UTC(2000+ +m[2],+m[3]-1,+m[4],21)),call:m[5]==='C',k:+m[6]/1000};}
  function chain(sym,codes){var s=SPOT[sym];var out={spot:s||null,contracts:{}};if(!s)return out;
    codes.forEach(function(c){var o=parseOcc(c);if(!o)return;var T=(o.exp-Date.now())/(365*864e5);if(T<=0)return;
      var b=bs(s,o.k,T,IV[sym]||0.3,o.call),mid=Math.round(b.price*100)/100,spr=Math.max(0.01,Math.round(mid*0.02*100)/100);
      out.contracts[c]={src:'demo',bid:Math.max(0.01,mid-spr/2),ask:mid+spr/2,last:mid,iv:IV[sym],delta:b.delta,gamma:b.gamma,theta:null,vega:null};});
    return out;}
  var J=function(o,st){return Promise.resolve(new Response(JSON.stringify(o),{status:st||200,headers:{'Content-Type':'application/json'}}));};
  var realFetch=window.fetch.bind(window);
  window.fetch=function(input,init){
    var u;try{u=new URL(typeof input==='string'?input:input.url,location.href);}catch(e){return realFetch(input,init);}
    if(u.origin===location.origin&&u.pathname.indexOf('/.netlify/functions/')===0){
      var fn=u.pathname.split('/').pop(),sym=(u.searchParams.get('symbol')||'').toUpperCase();
      if(fn==='quote'){var s=SPOT[sym];return s?J({c:s,pc:+(s/1.004).toFixed(2),d:+(s-s/1.004).toFixed(2),dp:0.4}):J({c:0});}
      if(fn==='optchain'){var out=chain(sym,(u.searchParams.get('contracts')||'').split(',').filter(Boolean));
        if(sym==='PEP'&&out.contracts){Object.keys(out.contracts).forEach(function(c){var o=parseOcc(c);if(!o||!o.call)return;var spot=SPOT.PEP,intr=Math.max(0,spot-o.k),mid=Math.round((intr+0.08)*100)/100;
          out.contracts[c]={src:'demo',bid:Math.max(0.01,mid-0.02),ask:mid+0.02,last:mid,iv:IV.PEP,delta:0.95,gamma:0.01,theta:null,vega:null};});}
        return J(out);}
      if(fn==='profile'){var svg='<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="30" fill="#1f2937"/><text x="32" y="42" text-anchor="middle" font-size="28" font-family="sans-serif" fill="#fff">'+(sym.charAt(0)||'?')+'</text></svg>';return J({logo:'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)});}
      if(fn==='earnings'||fn==='dividends'){
        var addN=function(n){var d=new Date();d.setUTCHours(12,0,0,0);d.setUTCDate(d.getUTCDate()+n);return d.toISOString().slice(0,10);};
        if(fn==='earnings'){
          var E={AMD:addN(4),PEP:addN(6),KO:addN(8),AAPL:addN(7)};
          return J(E[sym]?{date:E[sym],source:'demo'}:{date:null});
        }
        var D={PEP:{date:addN(3),amount:1.265},KO:{date:addN(20),amount:0.51},AAPL:{date:addN(20),amount:0.27}};
        return J(D[sym]?{symbol:sym,date:D[sym].date,amount:D[sym].amount,source:'demo'}:{symbol:sym,date:null,amount:null});
      }
      if(fn==='symbol'){var q=(u.searchParams.get('q')||'').toLowerCase();var all=[{symbol:'KO',name:'Coca-Cola'},{symbol:'AMD',name:'Advanced Micro Devices'},{symbol:'SOFI',name:'SoFi'},{symbol:'AAPL',name:'Apple'},{symbol:'MSFT',name:'Microsoft'},{symbol:'META',name:'Meta Platforms'},{symbol:'TSLA',name:'Tesla'},{symbol:'SPCX',name:'Space Exploration Technologies'},{symbol:'NVDA',name:'Nvidia'},{symbol:'PEP',name:'PepsiCo'}];return J({results:all.filter(function(x){return x.symbol.toLowerCase().indexOf(q)>=0||x.name.toLowerCase().indexOf(q)>=0;}).slice(0,8)});}
      if(fn==='histclose'){
        var HIST=Object.assign({TSLA:280},SPOT);
        var s0=HIST[sym];if(!s0)return J({symbol:sym,closes:{},spots:{},source:'demo'});
        var px=function(date){return{price:s0,precision:'day',bar:'1d',date:date};};
        var closes={},spots={};
        (u.searchParams.get('dates')||'').split(',').forEach(function(d){d=d.trim();if(/^\d{4}-\d{2}-\d{2}$/.test(d))closes[d]=px(d);});
        (u.searchParams.get('at')||'').split(',').forEach(function(at){at=at.trim();if(!at)return;var d=(at.match(/^\d{4}-\d{2}-\d{2}/)||[])[0];if(d)spots[at]=Object.assign({},px(d));});
        return J({symbol:sym,closes:closes,spots:spots,source:'demo'});
      }
      return J({error:'Not available in the demo.'},503);
    }
    return realFetch(input,init);
  };

  // 3. Seed: modest, made-up trades, dated relative to today.
  function seed(todayISO){
    var T=new Date((todayISO||new Date().toISOString().slice(0,10))+'T12:00:00Z');
    var iso=function(d){return d.toISOString().slice(0,10);};
    var add=function(n){var d=new Date(T);d.setUTCDate(d.getUTCDate()+n);return iso(d);};
    var fri=function(n){var d=new Date(T);d.setUTCDate(d.getUTCDate()+n);while(d.getUTCDay()!==5)d.setUTCDate(d.getUTCDate()+1);return iso(d);};
    var third=function(m){var d=new Date(Date.UTC(T.getUTCFullYear(),T.getUTCMonth()+m,1,12)),c=0;while(true){if(d.getUTCDay()===5&&++c===3)break;d.setUTCDate(d.getUTCDate()+1);}return iso(d);};
    var n=0,trades=[];
    var days=function(a,b){return Math.round((new Date(b)-new Date(a))/864e5);};
    var tr=function(w,tk,action,entered,o){o=o||{};var sh=o.shares||100,prem=o.premium||0,fees=o.fees!=null?o.fees:(action==='IN'||action==='OUT'?0:0.04*sh/100);
      var credit=action==='CSP'||action==='STOC'||action==='OUT'||action==='STC';
      var t={id:'dt'+(++n),wheelId:w,ticker:tk,action:action,entered:entered,expiry:o.expiry||null,strike:o.strike||null,delta:null,premium:prem,fees:fees,shares:sh,
        total:Math.round((credit?prem*sh-fees:prem*sh+fees)*100)/100,days:o.expiry?days(entered,o.expiry):0,ppd:0,verified:true,comment:'',createdAt:entered+'T15:00:00.000Z'};
      if(o.exp)t.expiredWorthless=true;trades.push(t);return t;};
    var wheels=[
      {id:'dw-pep',ticker:'PEP',label:'',company:'PepsiCo',status:'open',lastPrice:null,notes:'',createdAt:add(-80),sortOrder:0},
      {id:'dw-ko',ticker:'KO',label:'',company:'Coca-Cola',status:'open',lastPrice:null,notes:'',createdAt:add(-120),sortOrder:1},
      {id:'dw-amd',ticker:'AMD',label:'',company:'AMD',status:'open',lastPrice:null,notes:'',createdAt:add(-70),sortOrder:2},
      {id:'dw-sofi2',ticker:'SOFI',label:'',company:'SoFi',status:'open',lastPrice:null,notes:'',createdAt:add(-5),sortOrder:3},
      {id:'dw-sofi1',ticker:'SOFI',label:'',company:'SoFi',status:'closed',lastPrice:null,notes:'',createdAt:add(-150),sortOrder:4}];
    // PEP: assigned shares and an in-the-money covered call, so the demo can show earnings-before-expiry and early-assignment tags.
    var p1=fri(-45);
    tr('dw-pep','PEP','CSP',add(-80),{strike:140,expiry:p1,premium:2.10});
    tr('dw-pep','PEP','IN',p1,{strike:140,premium:140});
    tr('dw-pep','PEP','STOC',add(-8),{strike:140,expiry:fri(10),premium:2.40});
    // KO: puts that expired, then a buy back and a new put, then an open put.
    var e1=fri(-96),e2=fri(-68),e3=fri(-40),e4=fri(-12);
    tr('dw-ko','KO','CSP',add(-120),{strike:67.5,expiry:e1,premium:0.62,exp:true});
    tr('dw-ko','KO','CSP',add(days(iso(T),e1)+3),{strike:67.5,expiry:e2,premium:0.70,exp:true});
    tr('dw-ko','KO','CSP',add(days(iso(T),e2)+3),{strike:68,expiry:e3,premium:0.75});
    tr('dw-ko','KO','BTC',add(days(iso(T),e3)-3),{strike:68,expiry:e3,premium:1.40});
    tr('dw-ko','KO','CSP',add(days(iso(T),e3)-3),{strike:67,expiry:e4,premium:1.85,exp:true});
    tr('dw-ko','KO','CSP',add(-6),{strike:68,expiry:fri(12),premium:0.80});
    // AMD: a put expired, the next was assigned, then covered calls.
    var a1=fri(-52),a2=fri(-31),a3=fri(-14);
    tr('dw-amd','AMD','CSP',add(-70),{strike:150,expiry:a1,premium:3.10,exp:true});
    tr('dw-amd','AMD','CSP',add(days(iso(T),a1)+3),{strike:155,expiry:a2,premium:3.40});
    tr('dw-amd','AMD','IN',a2,{strike:155,premium:155});
    tr('dw-amd','AMD','STOC',add(days(iso(T),a2)+3),{strike:165,expiry:a3,premium:2.20,exp:true});
    tr('dw-amd','AMD','STOC',add(-10),{strike:165,expiry:fri(10),premium:2.60});
    // SOFI: assigned, covered calls, called away (closed wheel), then a fresh put.
    var s1=fri(-129),s2=fri(-108),s3=fri(-87);
    tr('dw-sofi1','SOFI','CSP',add(-150),{strike:15,expiry:s1,premium:0.32,shares:500});
    tr('dw-sofi1','SOFI','IN',s1,{strike:15,premium:15,shares:500});
    tr('dw-sofi1','SOFI','STOC',add(days(iso(T),s1)+1),{strike:16,expiry:s2,premium:0.28,shares:500,exp:true});
    tr('dw-sofi1','SOFI','STOC',add(days(iso(T),s2)+3),{strike:16,expiry:s3,premium:0.30,shares:500});
    tr('dw-sofi1','SOFI','OUT',s3,{strike:16,premium:16,shares:500});
    tr('dw-sofi2','SOFI','CSP',add(-5),{strike:15.5,expiry:fri(14),premium:0.34,shares:500});
    // LEAPs with calls sold against them (PMCC). One short call open.
    var k=0,L=function(o){var b={id:'dl'+(++k),groupId:'dg'+(o.g||k),status:'open',closePrice:null,closeDate:null,closeFees:0,qty:1,fees:0.65,markSrc:null,markAt:null,mark:null,delta:null,theta:null,iv:null,wheelId:null,notes:'',reviewDate:null,type:'C',side:'long'};for(var x in o)if(x!=='g')b[x]=o[x];return b;};
    var aapl=L({g:1,underlying:'AAPL',strike:200,expiry:third(14),entryPrice:50.0065,entryDate:add(-160),qty:2,fees:0,lots:[{type:'buy',date:add(-160),qty:1,price:58,fee:0.65},{type:'buy',date:add(-80),qty:1,price:42,fee:0.65}]});
    var msft=L({g:2,underlying:'MSFT',strike:400,expiry:third(20),entryPrice:96.0065,entryDate:add(-200),qty:1,fees:0,mark:118,lots:[{type:'buy',date:add(-200),qty:2,price:96,fee:1.30},{type:'sell',date:add(-45),qty:1,price:155,fee:0.65}]});
    var c1=L({g:3,underlying:'AAPL',side:'short',parentLeapId:aapl.id,strike:250,expiry:fri(-79),entryPrice:2.10,entryDate:add(-100),status:'expired',closePrice:0,closeDate:fri(-79)});
    var c2=L({g:4,underlying:'AAPL',side:'short',parentLeapId:aapl.id,strike:255,expiry:fri(-56),entryPrice:2.40,entryDate:add(-77),status:'closed',closePrice:3.90,closeDate:add(-60),closeFees:0.65});
    var c3=L({g:9,underlying:'AAPL',side:'short',parentLeapId:aapl.id,strike:260,expiry:fri(-35),entryPrice:3.20,entryDate:add(-60),status:'expired',closePrice:0,closeDate:fri(-35)});
    var c4=L({g:5,underlying:'AAPL',side:'short',parentLeapId:aapl.id,strike:255,expiry:fri(12),entryPrice:2.30,entryDate:add(-9)});
    var c5=L({g:6,underlying:'MSFT',side:'short',parentLeapId:msft.id,strike:470,expiry:fri(-154),entryPrice:8.40,entryDate:add(-175),status:'expired',closePrice:0,closeDate:fri(-154)});
    var c6=L({g:7,underlying:'MSFT',side:'short',parentLeapId:msft.id,strike:475,expiry:fri(-126),entryPrice:7.80,entryDate:add(-147),status:'expired',closePrice:0,closeDate:fri(-126)});
    var c7=L({g:8,underlying:'MSFT',side:'short',parentLeapId:msft.id,strike:480,expiry:fri(-98),entryPrice:9.20,entryDate:add(-119),status:'expired',closePrice:0,closeDate:fri(-98)});
    var c8=L({g:12,underlying:'MSFT',side:'short',parentLeapId:msft.id,strike:485,expiry:fri(-70),entryPrice:6.90,entryDate:add(-91),status:'closed',closePrice:1.40,closeDate:add(-75),closeFees:0.65});
    var c9=L({g:13,underlying:'MSFT',side:'short',parentLeapId:msft.id,strike:490,expiry:fri(-42),entryPrice:8.10,entryDate:add(-63),status:'expired',closePrice:0,closeDate:fri(-42)});
    var tsla=L({g:10,underlying:'TSLA',strike:250,expiry:third(-8),entryPrice:48.00,entryDate:add(-400),status:'closed',closePrice:36.00,closeDate:add(-300),closeFees:0.65});
    // INTC: one ACTIVE rolled chain. A $25 put rolled down twice ($24, then $23.50) for credits, so the card shows
    // "N% of $X chain" under Net P&L (now) and the roll popover shows Chain cashflow + "Now: +$X · N% captured".
    // Fixed ids + rollIds so an existing visitor's saved demo can get it added (see load()).
    wheels.push({id:'dw-intc',ticker:'INTC',label:'',company:'Intel',status:'open',lastPrice:null,notes:'',createdAt:add(-56),sortOrder:5});
    var ix=0,ti=function(action,entered,o,rollId){var t=tr('dw-intc','INTC',action,entered,o);t.id='dt-intc'+(++ix);if(rollId)t.rollId=rollId;return t;};
    var i1=fri(-28),i2=fri(-6),i3=fri(12);
    ti('CSP',add(-56),{strike:25,expiry:i1,premium:0.60});
    ti('BTC',add(-30),{strike:25,expiry:i1,premium:1.30},'dr-intc1');
    ti('CSP',add(-30),{strike:24,expiry:i2,premium:1.50},'dr-intc1');
    ti('BTC',add(-8),{strike:24,expiry:i2,premium:1.15},'dr-intc2');
    ti('CSP',add(-8),{strike:23.5,expiry:i3,premium:1.45},'dr-intc2');
    // NVDA (v482, the landing's wheel card): an ACTIVE rolled chain. A $180 put rolled down and out twice for credits
    // ($175, then $165): closed legs are a realised loss, the chain is a net credit, and Net P&L (now) is positive.
    wheels.push({id:'dw-nvdac',ticker:'NVDA',label:'',company:'Nvidia',status:'open',lastPrice:null,notes:'',createdAt:add(-56),sortOrder:6});
    var nx=0,tn=function(action,entered,o,rollId){var t=tr('dw-nvdac','NVDA',action,entered,o);t.id='dt-nvdac'+(++nx);if(rollId)t.rollId=rollId;return t;};
    tn('CSP',add(-56),{strike:180,expiry:i1,premium:4.80});
    tn('BTC',add(-30),{strike:180,expiry:i1,premium:9.40},'dr-nvdac1');
    tn('CSP',add(-30),{strike:175,expiry:i2,premium:9.90},'dr-nvdac1');
    tn('BTC',add(-8),{strike:175,expiry:i2,premium:6.20},'dr-nvdac2');
    tn('CSP',add(-8),{strike:165,expiry:i3,premium:6.40},'dr-nvdac2');
    // META (v482, the landing's LEAP card): two $550 LEAP calls, six calls sold against them, then one LEAP trimmed after a rally.
    // v484: the trim comes after the last call expires, so it is the trim that takes Net at Risk to $0 (House Money), as the landing ledger says.
    // Cash back exceeds the cost, so Net at Risk is $0 (House Money). Fixed ids so a saved demo can get it added (see load()).
    var meta=L({g:'meta',underlying:'META',strike:550,expiry:third(20),entryPrice:102.0065,entryDate:add(-210),qty:1,fees:0,lots:[{type:'buy',date:add(-210),qty:2,price:102,fee:1.30},{type:'sell',date:add(-14),qty:1,price:158,fee:0.65}]});meta.id='dl-meta';
    var mc=[[660,8.60,-185,-161],[670,7.90,-157,-133],[680,9.40,-129,-105],[690,7.20,-101,-77,1.60,-85],[700,8.30,-73,-49],[705,8.80,-45,-21]].map(function(r,j){
      var o={g:'meta'+(j+1),underlying:'META',side:'short',parentLeapId:meta.id,strike:r[0],expiry:fri(r[3]),entryPrice:r[1],entryDate:add(r[2])};
      if(r[4]!=null){o.status='closed';o.closePrice=r[4];o.closeDate=add(r[5]);o.closeFees=0.65;}else{o.status='expired';o.closePrice=0;o.closeDate=fri(r[3]);}
      var c=L(o);c.id='dl-metac'+(j+1);return c;});
    var spreads=[
      {id:'ds-aapl-pcs',ticker:'AAPL',subtype:'PCS',status:'open',qty:2,expiry:fri(24),openDate:add(-12),closeDate:null,openFees:1.30,closeFees:0,
        shortLeg:{strike:230,type:'P',openPrice:2.95,closePrice:null,fees:0.65,mark:null,markSrc:null,markAt:null},
        longLeg:{strike:225,type:'P',openPrice:1.15,closePrice:null,fees:0.65,mark:null,markSrc:null,markAt:null},
        rollId:null,rolledFrom:null,chainId:null,notes:'24 DTE defined-risk put credit spread'},
      {id:'ds-amd-pcs',ticker:'AMD',subtype:'PCS',status:'closed',qty:2,expiry:fri(-5),openDate:add(-33),closeDate:add(-10),openFees:1.30,closeFees:1.30,
        shortLeg:{strike:150,type:'P',openPrice:2.90,closePrice:0.65,fees:0.65,mark:null,markSrc:null,markAt:null},
        longLeg:{strike:145,type:'P',openPrice:1.45,closePrice:0.25,fees:0.65,mark:null,markSrc:null,markAt:null},
        rollId:null,rolledFrom:null,chainId:null,notes:'Closed early at ~72% of max profit'}
    ];
    return{wheels:wheels,trades:trades,opts:[aapl,msft,tsla,c1,c2,c3,c4,c5,c6,c7,c8,c9,meta].concat(mc),spreads:spreads};
  }
  function load(){try{var raw=localStorage.getItem(DATA_KEY);if(raw){var d=JSON.parse(raw);if(d&&Array.isArray(d.wheels)&&Array.isArray(d.trades)){
      var s=seed(),added=false;
      // v482: the dev-only NVDA test wheel is retired (NVDA is now the public rolled chain, dw-nvdac).
      var oldN=d.wheels.filter(function(w){return w.id==='dw-nvda'&&w.notes==='Test wheel (dev only)';}).map(function(w){return w.id;});
      if(oldN.length){d.wheels=d.wheels.filter(function(w){return oldN.indexOf(w.id)<0;});d.trades=d.trades.filter(function(t){return oldN.indexOf(t.wheelId)<0;});added=true;}
      if(!d.wheels.some(function(w){return w.id==='dw-nvdac';})){
        s.wheels.filter(function(w){return w.id==='dw-nvdac';}).forEach(function(w){d.wheels.push(w);});
        s.trades.filter(function(t){return t.wheelId==='dw-nvdac';}).forEach(function(t){d.trades.push(t);});added=true;}
      d.opts=d.opts||[];
      if(!d.opts.some(function(o){return o.id==='dl-meta';})){
        s.opts.filter(function(o){return o.id==='dl-meta'||o.parentLeapId==='dl-meta';}).forEach(function(o){d.opts.push(o);});added=true;}
      // v484: a saved META LEAP from v482/v483 had its trim before the last call expired; move the trim to the seed's date so the trim is what unlocks House Money
      (function(){var m=d.opts.filter(function(o){return o.id==='dl-meta';})[0],sm=s.opts.filter(function(o){return o.id==='dl-meta';})[0];if(!m||!sm||!Array.isArray(m.lots))return;
        var last='';d.opts.forEach(function(o){if(o.parentLeapId==='dl-meta'){var c=o.closeDate||o.expiry||'';if(c>last)last=c;}});
        var tr=m.lots.filter(function(l){return l.type==='sell'&&l.qty===1&&l.price===158;})[0],st=sm.lots.filter(function(l){return l.type==='sell';})[0];
        if(tr&&st&&tr.date<last){tr.date=st.date;added=true;}})();
      if(!d.wheels.some(function(w){return w.id==='dw-pep';})){
        s.wheels.filter(function(w){return w.id==='dw-pep';}).forEach(function(w){d.wheels.push(w);});
        s.trades.filter(function(t){return t.wheelId==='dw-pep';}).forEach(function(t){d.trades.push(t);});added=true;}
      if(!d.wheels.some(function(w){return w.id==='dw-intc';})){
        s.wheels.filter(function(w){return w.id==='dw-intc';}).forEach(function(w){d.wheels.push(w);});
        s.trades.filter(function(t){return t.wheelId==='dw-intc';}).forEach(function(t){d.trades.push(t);});added=true;}
      if(!Array.isArray(d.spreads)){d.spreads=s.spreads;added=true;}
      if(added)save(d);
      return{wheels:d.wheels,trades:d.trades,opts:d.opts||[],spreads:d.spreads||[]};}}}catch(e){}
    var s=seed();save(s);try{localStorage.setItem('wh-returnSet',JSON.stringify({base:'caw',account:0,target:null}));}catch(e){}return s;}
  var tmr=null,pending=null;
  function save(db){pending=db;clearTimeout(tmr);tmr=setTimeout(function(){try{localStorage.setItem(DATA_KEY,JSON.stringify({wheels:pending.wheels,trades:pending.trades,opts:(pending.opts||[]).map(function(l){var o={};for(var x in l)o[x]=l[x];o.mark=null;o.markSrc=null;o.markAt=null;return o;}),spreads:(pending.spreads||[]).map(function(sp){var o=JSON.parse(JSON.stringify(sp));if(o.shortLeg){o.shortLeg.mark=null;o.shortLeg.markSrc=null;o.shortLeg.markAt=null;}if(o.longLeg){o.longLeg.mark=null;o.longLeg.markSrc=null;o.longLeg.markAt=null;}return o;})}));}catch(e){}},50);}
  function reset(){if(!confirm('Reset the demo? Your changes here will be cleared and the sample trades put back.'))return;
    Object.keys(window.localStorage).forEach(function(k){if(k.indexOf(PREFIX)===0)ri.call(window.localStorage,k);});location.reload();}
  var SAMPLE=function(){var M=['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'],d=new Date(),e=new Date();e.setDate(e.getDate()+17);while(e.getDay()!==5)e.setDate(e.getDate()+1);
    return'Symbol: SOFI\nSOFI $15 Put '+M[e.getMonth()]+' '+e.getDate()+', '+e.getFullYear()+'\nSell to Open\nFilled '+M[d.getMonth()]+' '+d.getDate()+', '+d.getFullYear()+'\n5 contracts at $0.29\nRegulatory fees $0.20';};
  window.OT_DEMO={active:true,prefix:PREFIX,key:DATA_KEY,seed:seed,load:load,save:save,reset:reset,sample:SAMPLE,spots:SPOT};
})();
