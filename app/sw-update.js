// Activate a new service worker without a banner.
// v520: when an updated worker replaces an older one, reload once so the page runs the new code.
// Never reloads on the first install, while a modal is open, or more than once within 10 seconds.
(function(){
  if(!('serviceWorker' in navigator))return;
  var h=location.hostname;
  if(location.protocol!=='https:'&&h!=='localhost'&&h!=='127.0.0.1')return;
  var hadController=!!navigator.serviceWorker.controller;
  var reloaded=false;
  navigator.serviceWorker.addEventListener('controllerchange',function(){
    if(!hadController){hadController=!!navigator.serviceWorker.controller;return;}
    if(reloaded)return;
    // OpTrack modals use .mb.open; .mo.open and .sheet.open are checked as well.
    if(document.querySelector('.mo.open, .mb.open, .sheet.open'))return;
    var now=Date.now();
    try{
      var last=+sessionStorage.getItem('ot-sw-reload')||0;
      if(last&&Math.abs(now-last)<10000)return;
      sessionStorage.setItem('ot-sw-reload',String(now));
    }catch(e){return;} // without the persistent guard, do not risk a reload loop
    reloaded=true;
    location.reload();
  });
  navigator.serviceWorker.register('/sw.js',{updateViaCache:'none'}).then(function(reg){
    function check(){try{var r=reg.update();if(r&&r.catch)r.catch(function(){});}catch(e){}}
    reg.update();
    function nudge(){if(reg.waiting)reg.waiting.postMessage({type:'SKIP_WAITING'});}
    nudge();
    reg.addEventListener('updatefound',function(){
      var iw=reg.installing;if(!iw)return;
      iw.addEventListener('statechange',function(){if(iw.state==='installed')nudge();});
    });
    document.addEventListener('visibilitychange',function(){if(!document.hidden)check();});
    window.addEventListener('pageshow',function(){check();});
  }).catch(function(e){console.warn('SW register failed',e);});
})();
