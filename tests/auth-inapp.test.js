const test=require('node:test');const assert=require('node:assert');
const fs=require('fs'),path=require('path'),crypto=require('crypto');
const {extractFn}=require('./extract');
const A=path.join(__dirname,'..','app');
const IDX=fs.readFileSync(path.join(A,'index.html'),'utf8');
const APP=fs.readFileSync(path.join(A,'app.js'),'utf8');
const PIXEL=fs.readFileSync(path.join(A,'x-pixel.js'));
const PIXEL_SHA='441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed';
const FALLBACK="Google sign-in isn't available here. Sign up with email and password below, or open this page in Safari or Chrome.";

const YES=[
  ['Twitter iPhone (old, no Safari/)','Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Twitter for iPhone'],
  ['TwitterAndroid','Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 TwitterAndroid'],
  ['XApp','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 XApp/10.82'],
  ['FBAN','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/10.0.0]'],
  ['FBAV','Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.0.0 Mobile Safari/537.36 [FBAN/FB4A;FBAV/400.0.0.0]'],
  ['Instagram','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 10.0.0'],
  ['LinkedInApp','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 LinkedInApp/9.28.3346'],
  ['TikTok','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 TikTok 32.0.0'],
  ['Reddit','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Reddit/2024.22.0'],
  ['Snapchat','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Snapchat/12.87.0'],
  ['Line/','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Line/13.10.0'],
  ['Android ; wv','Mozilla/5.0 (Linux; Android 13; Pixel 7; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/120.0.6099.210 Mobile Safari/537.36'],
  ['iOS WKWebView (iPhone, no Safari/)','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'],
  ['iOS WKWebView (iPad, no Safari/)','Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148'],
];
const NO=[
  ['iOS Safari','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'],
  ['CriOS','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0.6099.119 Mobile/15E148 Safari/604.1'],
  ['FxiOS','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/120.0 Mobile/15E148 Safari/604.1'],
  ['EdgiOS','Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/120.0.0.0 Mobile/15E148 Safari/604.1'],
  ['desktop Chrome','Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36'],
  ['desktop Safari','Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15'],
  ['desktop Firefox','Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0'],
  ['Android Chrome','Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.210 Mobile Safari/537.36'],
  ['Android Chrome Custom Tab','Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.6099.210 Mobile Safari/537.36'],
];

function load(ua){
  const els={};
  function el(id, extra){
    els[id]=Object.assign({id,style:{},textContent:'',value:''},extra||{});
    return els[id];
  }
  el('auth-inapp-note');
  el('auth-google-btn',{style:{display:'flex'}});
  el('auth-google-or',{style:{display:'flex'}});
  el('auth-error',{style:{display:'none',background:'',borderColor:'',color:''}});
  el('auth-email');
  el('auth-password');
  el('auth-copy-link',{textContent:'Copy link'});
  const document={
    getElementById(id){return els[id]||null;},
    createElement(){return {style:{},setAttribute(){},select(){},value:''};},
    body:{appendChild(){},}
  };
  const navigator={userAgent:ua||'',clipboard:null};
  const location={href:'https://optrack.app/app/'};
  const store={};
  const sessionStorage={getItem(k){return Object.prototype.hasOwnProperty.call(store,k)?store[k]:null;},setItem(k,v){store[k]=String(v);},removeItem(k){delete store[k];}};
  const window={__otLandingUrl:undefined};
  const fn=new Function('navigator','document','window','location','sessionStorage',`
    let _pendingAuthError=null;
    ${extractFn('showAuthError')}
    ${extractFn('isInAppBrowser')}
    ${extractFn('updateAuthInAppNote')}
    ${extractFn('authLandingUrl')}
    const GOOGLE_UNAVAILABLE=${JSON.stringify(FALLBACK)};
    ${extractFn('googleAuthErrorMessage')}
    ${extractFn('handleGoogleAuthError')}
    return {isInAppBrowser,updateAuthInAppNote,authLandingUrl,googleAuthErrorMessage,handleGoogleAuthError,showAuthError,getPending(){return _pendingAuthError;}};
  `);
  const api=fn(navigator,document,window,location,sessionStorage);
  return {api,els,window,location,sessionStorage,navigator,document};
}

test('isInAppBrowser: X/Twitter, social apps, Android wv, iOS WKWebView are in-app',()=>{
  const {api}=load('Mozilla/5.0');
  for(const [name,ua] of YES){
    assert.strictEqual(api.isInAppBrowser(ua),true,name+' should be in-app: '+ua);
  }
});

test('isInAppBrowser: full Safari, CriOS, FxiOS, desktop browsers, Android Chrome / Custom Tab are not',()=>{
  const {api}=load('Mozilla/5.0');
  for(const [name,ua] of NO){
    assert.strictEqual(api.isInAppBrowser(ua),false,name+' should pass through: '+ua);
  }
});

test('in a webview, Google + or-divider are hidden, email form stays, muted note is shown',()=>{
  const ua=YES[0][1];
  const {api,els}=load(ua);
  api.updateAuthInAppNote();
  assert.strictEqual(els['auth-inapp-note'].style.display,'block');
  assert.strictEqual(els['auth-google-btn'].style.display,'none');
  assert.strictEqual(els['auth-google-or'].style.display,'none');
  assert.ok(els['auth-email']);
  assert.ok(els['auth-password']);
  // normal browser: Google stays visible, note hidden
  const desk=load(NO[4][1]); // desktop Chrome
  desk.api.updateAuthInAppNote();
  assert.strictEqual(desk.els['auth-inapp-note'].style.display,'none');
  assert.strictEqual(desk.els['auth-google-btn'].style.display,'flex');
  assert.strictEqual(desk.els['auth-google-or'].style.display,'flex');
});

test('modal copy: note sits under the email form, one muted line, Copy link; Google still in the markup for normal browsers',()=>{
  assert.ok(IDX.includes("To use Google sign-in, open this page in Safari or Chrome."));
  assert.ok(IDX.includes('id="auth-copy-link"')&&IDX.includes('Copy link'));
  assert.ok(!IDX.includes('Signing in from the X app?'));
  assert.ok(IDX.includes('id="auth-google-btn"')&&IDX.includes('Continue with Google'));
  assert.ok(IDX.includes('id="auth-google-or"'));
  const iFields=IDX.indexOf('class="au-fields"');
  const iSubmit=IDX.indexOf('id="auth-submit-btn"');
  const iNote=IDX.indexOf('id="auth-inapp-note"');
  const iOr=IDX.indexOf('id="auth-google-or"');
  const iGoogle=IDX.indexOf('id="auth-google-btn"');
  assert.ok(iFields<iSubmit&&iSubmit<iNote&&iNote<iOr&&iOr<iGoogle,'note is under the form, then or + Google');
  assert.ok(IDX.includes('window.__otLandingUrl=location.href')&&IDX.includes("sessionStorage.setItem('ot-landing-url'"));
});

test('authLandingUrl keeps next=bot and UTM from the pre-strip landing URL',()=>{
  const {api,window,sessionStorage,location}=load('Mozilla/5.0');
  const full='https://optrack.app/app/?signup=1&next=bot&utm_source=x&utm_campaign=split';
  window.__otLandingUrl=full;
  assert.strictEqual(api.authLandingUrl(),full);
  delete window.__otLandingUrl;
  sessionStorage.setItem('ot-landing-url',full);
  assert.strictEqual(api.authLandingUrl(),full);
  sessionStorage.removeItem('ot-landing-url');
  sessionStorage.setItem('ot-signup','1');
  sessionStorage.setItem('ot-next','bot');
  location.href='https://optrack.app/app/';
  const rebuilt=api.authLandingUrl();
  assert.ok(rebuilt.includes('next=bot')&&rebuilt.includes('signup=1'),rebuilt);
});

test('getRedirectResult and Google failures render an inline error in the sign-up box',()=>{
  const {api,els}=load(NO[4][1]); // desktop Chrome
  const blocked=[
    {code:'auth/popup-blocked'},
    {code:'auth/web-storage-unsupported'},
    {code:'auth/operation-not-supported-in-this-environment'},
    {code:'auth/popup-closed-by-user-in-webview'},
    {code:'auth/internal-error',message:'403 Error: disallowed_useragent'},
  ];
  for(const e of blocked){
    els['auth-error'].style.display='none';
    els['auth-error'].textContent='';
    const m=api.handleGoogleAuthError(e);
    assert.strictEqual(m,FALLBACK,e.code||e.message);
    assert.strictEqual(els['auth-error'].style.display,'block');
    assert.strictEqual(els['auth-error'].textContent,FALLBACK);
  }
  // user-cancelled popup on a normal browser stays silent
  els['auth-error'].style.display='none';
  els['auth-error'].textContent='';
  assert.strictEqual(api.googleAuthErrorMessage({code:'auth/popup-closed-by-user'}),null);
  assert.strictEqual(api.handleGoogleAuthError({code:'auth/popup-closed-by-user'}),null);
  assert.strictEqual(els['auth-error'].style.display,'none');
  // no-auth-event is ignored
  assert.strictEqual(api.handleGoogleAuthError({code:'auth/no-auth-event'}),null);
  // generic Google error still gets a friendly line
  const g=api.googleAuthErrorMessage({code:'auth/internal-error',message:'boom'});
  assert.ok(g&&/Google sign-in didn't work/.test(g),g);
  api.handleGoogleAuthError({code:'auth/internal-error',message:'boom'});
  assert.strictEqual(els['auth-error'].style.display,'block');
  assert.match(els['auth-error'].textContent,/Google sign-in didn't work/);
  // source: redirect catch and authGoogle surface handleGoogleAuthError, not console-only
  const redirect=APP.slice(APP.indexOf('const _googleRedirectReady'),APP.indexOf('if (APP_DEMO) demoBoot()'));
  assert.match(redirect,/handleGoogleAuthError\(e\)/);
  assert.doesNotMatch(redirect,/console\.error/);
  const google=extractFn('authGoogle');
  assert.match(google,/handleGoogleAuthError/);
  assert.match(google,/getAdditionalUserInfo\(cred\)/);
  assert.match(google,/info&&info\.isNewUser[\s\S]{0,120}trackXSignup/);
  assert.doesNotMatch(google,/signInWithRedirect/);
});

test('email sign-up still fires trackXSignup; x-pixel.js is unchanged',()=>{
  assert.strictEqual(crypto.createHash('sha256').update(PIXEL).digest('hex'),PIXEL_SHA);
  const email=extractFn('authSubmit');
  const start=email.indexOf('if(fresh){');
  const signupBranch=email.slice(start,email.indexOf('} else {',start));
  assert.match(signupBranch,/createUserWithEmailAndPassword/);
  assert.match(signupBranch,/trackXSignup/);
  assert.match(fs.readFileSync(path.join(A,'sw.js'),'utf8'),/optrack-v\d+/);
});
