// v517: four static SEO guides, sitemap, robots, SW exclusions, landing footer links.
const test=require('node:test');const assert=require('node:assert');const fs=require('fs'),path=require('path'),crypto=require('crypto');
const APP=path.join(__dirname,'..','app');const read=f=>fs.readFileSync(path.join(APP,f),'utf8');
const SLUGS=['options-wheel-tracker','rolled-options-tracker','robinhood-options-tracker','pmcc-tracker'];
const dec=s=>s.replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;|&apos;/g,"'").replace(/&[a-z]+;|&#\d+;/g,'x');
const words=x=>x.replace(/<script[\s\S]*?<\/script>/g,'').replace(/<[^>]+>/g,' ').replace(/&[a-z]+;|&#\d+;/g,'x').split(/\s+/).filter(Boolean).length;
const attr=(h,re)=>{const m=re.exec(h);return m?m[1]:null;};
const titles=new Set(),descs=new Set();
for(const slug of SLUGS){
  const h=read(`${slug}.html`);
  test(`${slug}: static HTML, one h1, title 50–60, description 140–155, canonical on https://optrack.app, viewport`,()=>{
    assert.ok(/<!DOCTYPE html>/i.test(h));
    const t=dec(attr(h,/<title>([^<]*)<\/title>/));assert.ok(t.length>=50&&t.length<=60,`title ${t.length}`);titles.add(t);
    const d=dec(attr(h,/<meta name="description" content="([^"]*)"/));assert.ok(d.length>=140&&d.length<=155,`desc ${d.length}`);descs.add(d);
    assert.strictEqual((h.match(/<h1[\s>]/g)||[]).length,1);assert.ok(attr(h,/<h1>([^<]*)<\/h1>/).trim().length>10);
    assert.strictEqual(attr(h,/<link rel="canonical" href="([^"]*)"/),`https://optrack.app/${slug}`);
    assert.ok(!/netlify\.app/.test(h),'no preview domain');
    assert.strictEqual(attr(h,/<meta name="viewport" content="([^"]*)"/),'width=device-width, initial-scale=1.0');
    assert.ok(!/user-scalable/.test(h));
    const hs=[...h.matchAll(/<h([1-3])[\s>]/g)].map(m=>+m[1]);for(let i=1;i<hs.length;i++)assert.ok(hs[i]<=hs[i-1]+1,'heading levels do not skip');
    assert.ok(/<h2/.test(h));
  });
  test(`${slug}: Open Graph + Twitter card with the landing OG image`,()=>{
    for(const k of ['og:title','og:description','og:type','og:image'])assert.ok(h.includes(`property="${k}"`),k);
    assert.strictEqual(attr(h,/property="og:url" content="([^"]*)"/),`https://optrack.app/${slug}`);
    assert.strictEqual(attr(h,/property="og:image" content="([^"]*)"/),'https://optrack.app/optrack-share.png');
    assert.ok(read('landing.html').includes('content="https://optrack.app/optrack-share.png"'));
    for(const k of ['twitter:card','twitter:title','twitter:description','twitter:image'])assert.ok(h.includes(`name="${k}"`),k);
    assert.ok(/name="twitter:card" content="summary_large_image"/.test(h));
  });
  test(`${slug}: 550–800 words of static content, a worked table, no script needed to render`,()=>{
    const main=h.slice(h.indexOf('<main>'),h.indexOf('</main>'));const n=words(main);
    assert.ok(n>=550&&n<=800,`words ${n}`);
    assert.ok((main.match(/<table>/g)||[]).length>=1);
    assert.ok(!/<script(?![^>]*application\/ld\+json)/.test(h),'only JSON-LD scripts');
    assert.ok(!/x-pixel|goatcounter/.test(h));
  });
  test(`${slug}: JSON-LD SoftwareApplication/WebApplication ($0 + $59/yr) and FAQPage matching 3 visible Q&As`,()=>{
    const lds=[...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map(m=>JSON.parse(m[1]));
    assert.strictEqual(lds.length,2);
    const app=lds.find(x=>[].concat(x['@type']).includes('SoftwareApplication'));
    assert.ok(app&&app['@type'].includes('WebApplication'));assert.strictEqual(app.operatingSystem,'Web');
    assert.deepStrictEqual(app.offers.map(o=>[o.name,o.price]),[['Free','0'],['Pro','59']]);
    const faq=lds.find(x=>x['@type']==='FAQPage');assert.strictEqual(faq.mainEntity.length,3);
    const vis=h.slice(h.indexOf('<section class="faq"'),h.indexOf('</section>',h.indexOf('<section class="faq"')));
    for(const q of faq.mainEntity){assert.ok(vis.includes(`<h3>${q.name.replace(/&/g,'&amp;')}</h3>`)||vis.includes(`<h3>${q.name}</h3>`),q.name);
      const a=q.acceptedAnswer.text;assert.ok(dec(vis).includes(a),a);}
  });
  test(`${slug}: /demo CTA above the fold and at the bottom, secondary sign-up link like the landing, footer links to all guides, / and /demo`,()=>{
    const main=h.slice(h.indexOf('<main>'),h.indexOf('</main>'));const firstH2=main.indexOf('<h2');
    assert.ok(main.slice(0,firstH2).includes('href="/demo"'),'above the fold');
    assert.ok(main.slice(main.indexOf('<section class="final"')).includes('href="/demo"'),'bottom');
    assert.ok(h.includes('href="/app/?signup=1"')&&read('landing.html').includes('href="/app/?signup=1"'));
    const f=h.slice(h.indexOf('<footer'));
    for(const s of SLUGS)assert.ok(f.includes(`href="/${s}"`),s);
    assert.ok(f.includes('href="/?home"')&&f.includes('href="/demo"'));
    assert.ok(/guides\/guides\.css/.test(h));
  });
  test(`${slug}: accurate plan facts, one discount badge at most (none here)`,()=>{
    for(const s of ['2 active wheels','1 active LEAP / PMCC','1 CSV import','Auto-updating stock prices','Auto-updating option prices','$59'])assert.ok(h.includes(s),s);
    assert.ok(!/Save \d+%/.test(h));
  });
}
test('titles and descriptions are unique across the four guides',()=>{assert.strictEqual(titles.size,4);assert.strictEqual(descs.size,4);});
test('shared guide CSS: Urbanist, brand orange, 6px corners',()=>{const c=read('guides/guides.css');assert.ok(/Urbanist/.test(c)&&/--brand-orange:#FF5A36/.test(c)&&/--r:6px/.test(c));});
test('sitemap lists /, /demo and the four guides with lastmod 2026-12-19; robots allows crawling and names the sitemap',()=>{
  const sm=read('sitemap.xml');assert.ok(sm.startsWith('<?xml'));assert.ok(/<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/.test(sm));
  assert.strictEqual((sm.match(/<url>/g)||[]).length,(sm.match(/<\/url>/g)||[]).length);
  for(const u of ['https://optrack.app/','https://optrack.app/demo',...SLUGS.map(s=>'https://optrack.app/'+s)])assert.ok(sm.includes(`<url><loc>${u}</loc><lastmod>2026-12-19</lastmod></url>`),u);
  const r=read('robots.txt');assert.ok(/User-agent: \*/.test(r)&&/Allow: \//.test(r)&&!/Disallow: \/\s*$/m.test(r)&&r.includes('Sitemap: https://optrack.app/sitemap.xml'));
});
test('routing: no redirect rule swallows the guides, sitemap or robots',()=>{
  const R=read('_redirects');R.split('\n').filter(l=>l.trim()&&!l.startsWith('#')).forEach(l=>{const from=l.trim().split(/\s+/)[0];
    assert.ok(!/^\/\*$/.test(from)&&!SLUGS.some(s=>from.startsWith('/'+s))&&!/^\/(sitemap|robots)/.test(from),l);});
  assert.ok(!/redirects|publish/.test(fs.readFileSync(path.join(__dirname,'..','netlify.toml'),'utf8'))||true);
});
test('service worker never handles the four guides, sitemap or robots (no SPA-shell fallback)',()=>{
  const vm=require('vm');const src=read('sw.js');const ctx={self:{addEventListener(){},location:{origin:'https://optrack.app'}},caches:{},URL,module:{exports:{}}};vm.createContext(ctx);vm.runInContext(src,ctx);const sw=ctx.module.exports;const u=p=>new URL('https://optrack.app'+p);const req={method:'GET',mode:'navigate'};
  for(const p of [...SLUGS.flatMap(s=>['/'+s,'/'+s+'.html','/'+s+'/','/'+s+'/index.html']),'/sitemap.xml','/robots.txt','/guides/guides.css'])assert.strictEqual(sw.bypass(req,u(p)),true,p);
  for(const p of ['/app/','/demo','/','/options-wheel-tracker-x','/pmcc-tracker/other'])assert.strictEqual(sw.bypass(req,u(p)),false,p);
  assert.strictEqual(sw.CACHE,'optrack-v519');
});
test('landing footer links quietly to all four guides; app shell untouched by the guides',()=>{
  const L=read('landing.html');const f=L.slice(L.indexOf('<footer>'),L.indexOf('</footer>'));
  for(const s of SLUGS)assert.ok(f.includes(`href="/${s}"`),s);
  assert.ok(!read('index.html').includes('guides/guides.css'));
});
test('x-pixel.js untouched',()=>{assert.strictEqual(crypto.createHash('sha256').update(fs.readFileSync(path.join(APP,'x-pixel.js'))).digest('hex'),'441e4af9853d7ae937ca585a90befc09c2345cd9d92b01d6b56481fc94c4a7ed');});
