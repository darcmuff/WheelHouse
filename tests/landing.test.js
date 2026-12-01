const{appSrc}=require('./appsrc');
const test=require('node:test');const assert=require('node:assert');const fs=require('fs'),path=require('path');
const A=path.join(__dirname,'..','app');const L=fs.readFileSync(path.join(A,'landing.html'),'utf8');const R=fs.readFileSync(path.join(A,'_redirects'),'utf8');
const{analyticsTag,countEvent}=require('../app/analytics.js');
test('root shows the landing page; /app/ and /index.html are the app',()=>{assert.ok(/^\/\s+\/landing\.html\s+200!$/m.test(R));assert.ok(/^\/app\s+\/index\.html\s+200$/m.test(R)&&/^\/app\/\*\s+\/index\.html\s+200$/m.test(R));assert.ok(!/301/.test(R.replace(/^#.*$/mg,'')),'no slash redirect loop');
  const h=appSrc();assert.ok(h.includes('<base href="/">'));});
test('installed app and returning users skip the landing page',()=>{assert.ok(L.includes("display-mode: standalone")&&L.includes("'wh-view'")&&L.includes("location.replace('/app/'"));assert.ok(L.indexOf('location.replace')<L.indexOf('<style>'),'redirect runs before anything renders');assert.ok(L.includes("ot-open-app=1")&&L.includes("document.cookie"),'fallback redirect sets the cookie');});
test('returning visits to / are rewritten to the app in one document load',()=>{
  const edge=fs.readFileSync(path.join(__dirname,'..','netlify/edge-functions/open-app.js'),'utf8');
  const toml=fs.readFileSync(path.join(__dirname,'..','netlify.toml'),'utf8');
  const h=appSrc();
  assert.ok(edge.includes("cookies.get('ot-open-app')")&&edge.includes("context.rewrite('/index.html')")&&edge.includes("searchParams.has('home')"));
  assert.ok(toml.includes('open-app')&&toml.includes('path = "/"'));
  assert.ok(h.includes("ot-open-app=1")&&h.includes("history.replaceState(null,'','/app/'"));
  assert.ok(!h.includes("location.replace('/app/'")||h.indexOf("history.replaceState(null,'','/app/'")>0);
});
test('installed app keeps its identity',()=>{const m=JSON.parse(fs.readFileSync(path.join(A,'manifest.json'),'utf8'));assert.strictEqual(m.id,'/');assert.strictEqual(m.start_url,'/app/');assert.strictEqual(m.scope,'/');});
test('landing, app and start all link /manifest.json and register the service worker',()=>{
  const start=fs.readFileSync(path.join(A,'start.html'),'utf8');
  const app=appSrc();
  for (const [name,src] of [['landing',L],['start',start],['app',app]]){
    assert.ok(src.includes('rel="manifest" href="/manifest.json"'), name+' manifest');
    assert.ok(src.includes('src="sw-update.js"')||src.includes("src='sw-update.js'"), name+' sw');
  }
  assert.ok(!start.includes('pwa-install')&&!L.includes('pwa-install')&&!app.includes('pwa-install.js'));
  assert.ok(!fs.existsSync(path.join(A,'pwa-install.js')),'pwa-install.js removed');
  for (const [name,src] of [['landing',L],['start',start],['app',app]]){
    assert.ok(!/preventDefault\s*\(/.test(src)||!src.includes('beforeinstallprompt')||!/beforeinstallprompt[\s\S]{0,80}preventDefault/.test(src), name+' no preventDefault on beforeinstallprompt');
    assert.ok(!src.includes('Install app')&&!src.includes('Add to Home Screen')&&!src.includes('id="tn-install"')&&!src.includes('id="pwa-foot"')&&!src.includes('id="settings-install"')&&!src.includes('promptPwaInstall')&&!src.includes('data-pwa-install'), name+' no written install UI');
  }
  assert.ok(!/beforeinstallprompt[^;]*preventDefault/.test(app));
});
test('v481 landing: dark hero, proof blocks, Free vs Pro, tools strip, quiet final CTA; legal and not-financial-advice kept; no hype',()=>{
  const i=id=>L.indexOf('id="'+id+'"');
  assert.ok(i('hero')>0&&i('hero')<i('proof-chain')&&i('proof-import')<i('plans')&&i('plans')<i('tools')&&i('tools')<i('final'),'flow order');
  ['Not financial advice','legal.html#privacy','legal.html#terms','legal.html#advice','Start free','Sign in','Try live demo','id="plans"','id="start-free"','id="try-demo"','id="signin-top"','id="go-pro"','href="/app/?signup=1"','Start 14-day Pro trial','Demo data','PMCC','SmartScan'].forEach(s=>assert.ok(L.includes(s),s));
  assert.ok(L.includes("otCount('/start-free')")&&L.includes("otCount('/demo')")&&L.includes("otCount('/go-pro')"));
  assert.ok(!L.includes('checkout='),'logged-out Pro CTA must not pass a checkout param');
  assert.ok(!L.includes('id="signin-hero"')&&!L.includes('I have an account'),'hero row has no Sign in button');
  assert.ok(!/retired roofer|\breviews\b|testimonial|customer review|★|financial freedom|passive income|guaranteed|game.?changer|revolutionary/i.test(L));
  assert.ok(!/Plaid|no one sees your broker|partnership|xAI/i.test(L));
  assert.ok(!L.includes('id="grokbot"')&&!L.includes('id="usp-broker"')&&!L.includes('img/select-net.png'),'v481 removed sections stay gone');
  assert.ok(L.includes('--bg:#0b0c0f')&&L.includes('--brand-orange:#FF5A36')&&L.includes('--r:6px'),'dark, brand orange, 6px corners');
  assert.ok(/class="nfa"/.test(L)&&!/#FFF8E6|#F0D58A/i.test(L),'not-financial-advice is quiet grey, not a yellow box');});
test('landing drop the roll tagline, keep wheel wording, real v480 demo cards in the hero',()=>{
  assert.ok(!/no such thing as a roll/i.test(L));
  assert.ok(!/\brotation\b/i.test(L),'say wheel, never rotation');
  ['img/lp-wheel.webp','img/lp-leap.webp','img/lp-wheel-m.webp','img/lp-leap-m.webp'].forEach(f=>{assert.ok(L.includes(f),f);assert.ok(fs.existsSync(path.join(A,f)),f);});
  assert.ok(fs.existsSync(path.join(A,'img/hero-wheel.webp'))&&fs.existsSync(path.join(A,'img/hero-leap.webp')),'the app sign-in screen still uses the older hero images');
  assert.ok(L.includes('background:var(--brand-orange)'));
});
test('landing is light: no external CSS/fonts, images small',()=>{assert.ok(!/<link[^>]+stylesheet/.test(L));fs.readdirSync(path.join(A,'img')).forEach(f=>assert.ok(fs.statSync(path.join(A,'img',f)).size<60000,f));});
test('analytics: goatcounter on the public site, cookie-free providers only, never on localhost or a simulator run',()=>{const ctx={window:{}};require('vm').runInNewContext(fs.readFileSync(path.join(A,'brand.js'),'utf8'),ctx);
  const live=analyticsTag(ctx.window.BRAND.analytics,'optrack.app');
  assert.strictEqual(live&&live.src,'https://gc.zgo.at/count.js');assert.strictEqual(live.attrs['data-goatcounter'],'https://optrack.goatcounter.com/count');
  assert.strictEqual(analyticsTag(ctx.window.BRAND.analytics,'localhost'),null);assert.strictEqual(analyticsTag(ctx.window.BRAND.analytics,'127.0.0.1'),null);
  assert.strictEqual(analyticsTag({provider:'plausible',domain:'optrack.app'},'optrack.app').attrs['data-domain'],'optrack.app');assert.strictEqual(analyticsTag({provider:'plausible',domain:'optrack.app'},'localhost'),null);
  assert.ok(analyticsTag({provider:'goatcounter',goatcounter:'https://optrack.goatcounter.com/count'},'a').src.includes('gc.zgo.at'));assert.strictEqual(analyticsTag({provider:'goatcounter',goatcounter:'https://evil.com/x'},'a'),null);
  assert.strictEqual(countEvent('/start-free','optrack.app',false),true);
  assert.strictEqual(countEvent('/start-free','localhost',false),false);
  assert.strictEqual(countEvent('/go-pro','optrack.app',true),false);
  ['index.html','landing.html','start.html','legal.html'].forEach(f=>{const h=fs.readFileSync(path.join(A,f),'utf8');assert.ok(h.indexOf('src="brand.js"')>=0&&h.indexOf('src="brand.js"')<h.indexOf('src="analytics.js"'),f);});
  const S=fs.readFileSync(path.join(A,'start.html'),'utf8');
  assert.ok(S.includes('id="go-free"')&&S.includes('href="/app/?signup=1"')&&S.includes('Start 14-day Pro trial')&&!S.includes('checkout=')&&S.includes('href="/app/">Sign in'));
  const H=appSrc();
  assert.ok(H.includes("sessionStorage.setItem('ot-signup','1')")&&H.includes("otTrack('/signup-complete')")&&H.includes("otTrack('/first-trade-saved')"));});
test('service worker keeps the app, not the landing page, as the offline shell',()=>{const s=fs.readFileSync(path.join(A,'sw.js'),'utf8');assert.ok(s.includes("const SHELL = './index.html'")&&s.includes('x.put(SHELL, c)'));});

test('Firebase auth helper is proxied; authDomain is optrack.app only on that host',()=>{
  const authRule=/^\/__\/auth\/\*\s+https:\/\/wheelhouse-61982\.firebaseapp\.com\/__\/auth\/:splat\s+200$/m;
  const fbRule=/^\/__\/firebase\/\*\s+https:\/\/wheelhouse-61982\.firebaseapp\.com\/__\/firebase\/:splat\s+200$/m;
  assert.ok(authRule.test(R)&&fbRule.test(R));
  assert.ok(R.search(authRule)<R.search(/^\/\s+\/landing\.html/m),'proxy rules sit before the SPA catch-all');
  const h=appSrc();
  assert.ok(h.includes("location.hostname === 'optrack.app' ? location.hostname : \"wheelhouse-61982.firebaseapp.com\""));
  assert.ok(!/authDomain:[^\n]*netlify\.app/.test(h),'dev Netlify hosts stay on firebaseapp.com');
});
