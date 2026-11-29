// Renders the 1200×630 share images for /tools/ pages: node scripts/tools-og.js
// Output: app/tools/og-tools.png, og-rolled.png, og-wheel.png. Needs Chrome (CHROME env or /usr/bin/google-chrome).
const { chromium } = require('playwright');
const path = require('path');
const A = path.join(__dirname, '..', 'app');
const url = f => 'file://' + path.join(A, f);
const css = `@font-face{font-family:U;font-weight:100 900;src:url('${url('urbanist-var.woff2')}')}@font-face{font-family:N;font-weight:900;src:url('${url('nunito-900.woff2')}')}
*{box-sizing:border-box;margin:0}body{width:1200px;height:630px;background:#111;color:#F5F3EE;font-family:U,sans-serif;padding:64px 72px;display:flex;flex-direction:column;justify-content:space-between;
background:radial-gradient(60% 120% at 100% 0%,rgba(255,90,54,.30) 0%,rgba(255,90,54,0) 65%),#111}
.top{display:flex;align-items:center;gap:14px}.top img{height:56px}.wm{font-family:N;font-size:44px;transform:skewX(-9deg);display:inline-block}
.k{color:#FF5A36;font-weight:800;letter-spacing:.12em;text-transform:uppercase;font-size:22px;margin-bottom:14px}
h1{font-size:64px;line-height:1.05;font-weight:840;letter-spacing:-.02em;max-width:1000px}
.row{display:flex;gap:20px}.box{flex:1;background:#1C1C1E;border:1px solid #2c2c30;border-radius:6px;padding:22px 26px}
.box .l{color:#9A9A9F;font-size:22px;font-weight:700}.box .v{font-size:52px;font-weight:840;font-variant-numeric:tabular-nums}.g{color:#3DDC84}.r{color:#FF8A8A}
.foot{color:#c9c7c2;font-size:24px;font-weight:600}`;
const top = `<div class="top"><img src="${url('logo-mark.svg')}"><span class="wm">OpTrack</span></div>`;
const pages = {
  'og-rolled.png': `${top}<div><div class="k">Free calculator</div><h1>Rolled option net P&amp;L and true break-even</h1></div>
    <div class="row"><div class="box"><div class="l">What your broker shows</div><div class="v g">+$114.35</div></div><div class="box"><div class="l">True chain net P&amp;L (now)</div><div class="v r">-$76.95</div></div></div>
    <div class="foot">optrack.app/tools · example figures</div>`,
  'og-wheel.png': `${top}<div><div class="k">Free calculator</div><h1>Wheel strategy adjusted cost basis and AROC</h1></div>
    <div class="row"><div class="box"><div class="l">Assigned at</div><div class="v">$50.00</div></div><div class="box"><div class="l">Adjusted cost basis</div><div class="v g">$46.96</div></div><div class="box"><div class="l">AROC</div><div class="v g">30.0%</div></div></div>
    <div class="foot">optrack.app/tools · example figures</div>`,
  'og-tools.png': `${top}<div><div class="k">Free tools</div><h1>Options calculators for rolls and the wheel</h1></div>
    <div class="row"><div class="box"><div class="l">Rolled option calculator</div><div class="v" style="font-size:34px">Chain net P&amp;L · break-even</div></div><div class="box"><div class="l">Wheel calculator</div><div class="v" style="font-size:34px">Cost basis · AROC</div></div></div>
    <div class="foot">optrack.app/tools · no sign-up</div>`
};
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
  const p = await b.newPage({ viewport: { width: 1200, height: 630 } });
  for (const [f, body] of Object.entries(pages)) {
    const tmp = path.join(require('os').tmpdir(), 'tools-og.html');
    require('fs').writeFileSync(tmp, `<!doctype html><html><head><style>${css}</style></head><body>${body}</body></html>`);
    await p.goto('file://' + tmp, { waitUntil: 'load' });
    await p.evaluate(() => document.fonts.ready);
    await p.screenshot({ path: path.join(A, 'tools', f), type: 'png' });
    console.log(f);
  }
  await b.close();
})();
