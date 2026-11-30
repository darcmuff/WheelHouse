// leapwhatif.test.js — v471: the LEAP "What if?" panel is a white box inside .lcw .lc-body, which repaints
// --text/--text2/--text3/--border… to white for the gradient. The panel must restore the normal palette,
// or its labels, typed numbers, placeholders and result rows render white-on-white (blank inputs, empty gap).
const test=require('node:test');const assert=require('node:assert');
const{appCss}=require('./appsrc');
const CSS=appCss();
const block=sel=>{const re=new RegExp('(?:^|[}\\s])'+sel.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+'\\s*\\{([^}]*)\\}','m');const m=CSS.match(re);return m?m[1]:null;};

test('LEAP body still paints white text on the gradient (the source of the leak)',()=>{
  const m=CSS.match(/\.lcw \.lc-body,[^{]*\{([^}]*)\}/);
  assert.ok(m,'LEAP white-zone rule exists');
  assert.match(m[1],/--text:#fff/);
});

test('LEAP What if? panel restores every repainted colour token to the normal theme value',()=>{
  const white=CSS.match(/\.lcw \.lc-body,[^{]*\{([^}]*)\}/)[1];
  const vars=[...white.matchAll(/--([a-z0-9]+):/g)].map(m=>m[1]);
  assert.ok(vars.length>=10,'found the repainted tokens');
  const save=block('.lcw');
  assert.ok(save,'.lcw captures the normal palette before .lc-body repaints it');
  const restore=block('.lcw .lc-body .wl-wi');
  assert.ok(restore,'.lcw .lc-body .wl-wi restores the palette');
  for(const v of vars){
    assert.match(save,new RegExp('--wi-'+v+':var\\(--'+v+'\\)'),`.lcw saves --${v}`);
    assert.match(restore,new RegExp('--'+v+':var\\(--wi-'+v+'\\)'),`panel restores --${v}`);
  }
  assert.match(restore,/color:var\(--text2\)/,'panel text uses the restored --text2, not white');
});

test('Wheel What if? sits outside the white zones, so it needs no restore',()=>{
  const wz=CSS.match(/\.wc>\.rot-header,[^{]*\{/)[0];
  assert.doesNotMatch(wz,/wl-body|wl-wi/);
});
