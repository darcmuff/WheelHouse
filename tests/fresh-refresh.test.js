// v520: every refresh or fresh open gets fresh code and fresh trades on the first try.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path'), vm = require('vm');
const { extractFn } = require('./extract');

const read = f => fs.readFileSync(path.join(__dirname, '..', 'app', f), 'utf8');
const tick = () => new Promise(r => setTimeout(r, 0));

function swHarness() {
  const handlers = {};
  const state = { offline: false, fetches: [], matches: [], puts: [], status: 200, type: 'basic' };
  const cached = new Map();
  const key = r => {
    const u = new URL(typeof r === 'string' ? r : r.url, 'https://optrack.app/');
    return u.pathname;
  };
  const caches = {
    open: async name => ({ put: async (r, res) => { state.puts.push({ name, url: typeof r === 'string' ? r : r.url, body: res.body }); } }),
    match: async (r, o) => { state.matches.push({ url: typeof r === 'string' ? r : r.url, o }); return cached.get(key(r)); }
  };
  const self = { location: new URL('https://optrack.app/sw.js'), addEventListener(t, f) { handlers[t] = f; } };
  const fetch = async (r, o) => {
    state.fetches.push({ url: r.url, o });
    if (state.offline) throw new TypeError('Failed to fetch');
    const res = { ok: state.status >= 200 && state.status < 300, status: state.status, type: state.type, body: 'fresh' };
    res.clone = () => res;
    return res;
  };
  const ctx = { self, caches, fetch, URL, Request, module: { exports: {} } };
  vm.createContext(ctx);
  vm.runInContext(read('sw.js'), ctx);
  async function request(p, mode = 'cors') {
    let responded = false, promise;
    const req = { url: new URL(p, 'https://optrack.app/').href, method: 'GET', mode };
    handlers.fetch({ request: req, respondWith(x) { responded = true; promise = x; }, waitUntil() {} });
    const res = responded ? await promise : undefined;
    await tick();
    return { responded, res };
  }
  return { state, cached, request, exports: ctx.module.exports };
}

test('sw: app scripts and styles are network-first with no-cache, update the cache, and fall back only offline', async () => {
  const files = ['/app.js', '/app.css', '/ledger.js', '/spreads-math.js', '/demo.js', '/popular.js', '/delta.js', '/analytics.js',
    '/wc-brand.js', '/sw-update.js', '/brand.js', '/entitlement.js', '/import-parsers.js', '/import-vision.js'];
  for (const f of files) {
    const h = swHarness();
    h.cached.set(f, { body: 'stale' });
    const online = await h.request(f + '?v=1');
    assert.equal(online.res.body, 'fresh', f);
    assert.equal(h.state.fetches.length, 1, f);
    assert.equal(h.state.fetches[0].o.cache, 'no-cache', f);
    assert.equal(h.state.matches.length, 0, f + ' must not read cache while online');
    assert.deepEqual(h.state.puts, [{ name: 'optrack-v520', url: 'https://optrack.app' + f + '?v=1', body: 'fresh' }], f);

    h.state.offline = true;
    const offline = await h.request(f + '?v=1');
    assert.equal(offline.res.body, 'stale', f);
    assert.equal(h.state.matches.length, 1, f);
    assert.equal(h.state.matches[0].o.ignoreSearch, true, f);
  }
});

test('sw: failed or non-basic script responses are not cached and are not replaced by cache', async () => {
  for (const [status, type] of [[404, 'basic'], [500, 'basic'], [200, 'cors']]) {
    const h = swHarness();
    h.cached.set('/app.js', { body: 'stale' });
    h.state.status = status; h.state.type = type;
    const r = await h.request('/app.js');
    assert.equal(r.res.status, status);
    assert.equal(h.state.puts.length, 0);
    assert.equal(h.state.matches.length, 0);
  }
});

test('sw: HTML pages are network-first with no-cache and fall back to the cached shell offline', async () => {
  const h = swHarness();
  h.cached.set('/index.html', { body: 'cached shell' });
  for (const p of ['/app/', '/demo', '/legal.html']) {
    const r = await h.request(p, 'navigate');
    assert.equal(r.res.body, 'fresh', p);
    assert.equal(h.state.fetches.at(-1).o.cache, 'no-cache', p);
  }
  h.state.offline = true;
  assert.equal((await h.request('/app/', 'navigate')).res.body, 'cached shell');
});

test('sw: fonts, icons, SVGs and images stay cache-first', async () => {
  for (const f of ['/nunito-900.woff2', '/urbanist-var.woff2', '/icon-192.png', '/favicon.ico', '/logo-mark.svg?v=372', '/optrack-share.png']) {
    const h = swHarness();
    h.cached.set(f.split('?')[0], { body: 'cached media' });
    const r = await h.request(f);
    assert.equal(r.res.body, 'cached media', f);
    assert.equal(h.state.fetches.length, 0, f);
  }
});

test('sw: sw.js, SEO static routes and other origins are bypassed', async () => {
  const h = swHarness();
  for (const p of ['/sw.js', '/options-wheel-tracker', '/rolled-options-tracker', '/robinhood-options-tracker', '/pmcc-tracker',
    '/options-wheel-tracker.html', '/pmcc-tracker/', '/sitemap.xml', '/robots.txt', '/guides/guide.js', '/guides/guide.css',
    '/api/x.js', '/.netlify/functions/x', 'https://cdn.example.com/lib.js']) {
    const r = await h.request(p);
    assert.equal(r.responded, false, p);
  }
  assert.equal(h.state.fetches.length, 0);
});

function listenerTarget() {
  const m = {};
  return {
    addEventListener(t, f) { (m[t] = m[t] || []).push(f); },
    emit(t, e) { for (const f of m[t] || []) f(e || {}); }
  };
}

function updateHarness(opts = {}) {
  const store = opts.store || new Map();
  const clock = opts.clock || { now: 1000000 };
  const sw = listenerTarget();
  const document = listenerTarget();
  const window = listenerTarget();
  const state = { reloads: 0, updates: 0, modal: opts.modal || null, registeredAfterListener: false };
  sw.controller = opts.controller ? { id: 'old' } : null;
  const reg = listenerTarget();
  reg.update = () => { state.updates++; return Promise.resolve(); };
  sw.register = () => {
    sw.emit('probe');
    state.registeredAfterListener = true;
    return Promise.resolve(reg);
  };
  document.hidden = false;
  document.querySelector = sel => {
    if (!state.modal) return null;
    return sel.split(',').map(x => x.trim()).includes(state.modal) ? {} : null;
  };
  const location = { hostname: 'optrack.app', protocol: 'https:', reload() { state.reloads++; } };
  const sessionStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => store.set(k, String(v))
  };
  const ctx = { navigator: { serviceWorker: sw }, document, window, location, sessionStorage, console, Date: { now: () => clock.now } };
  vm.createContext(ctx);
  vm.runInContext(read('sw-update.js'), ctx);
  const change = () => { sw.controller = { id: 'new' }; sw.emit('controllerchange'); };
  return { state, sw, document, window, store, clock, change };
}

test('sw-update: reloads once when an updated worker replaces an existing controller', async () => {
  const h = updateHarness({ controller: true });
  await tick();
  h.change();
  assert.equal(h.state.reloads, 1);
  h.clock.now += 60000;
  h.change();
  assert.equal(h.state.reloads, 1, 'in-memory flag prevents a second reload');
});

test('sw-update: first-ever install does not reload', async () => {
  const h = updateHarness({ controller: false });
  await tick();
  h.change();
  assert.equal(h.state.reloads, 0);
});

test('sw-update: does not reload while a modal or sheet is open', async () => {
  for (const modal of ['.mb.open', '.mo.open', '.sheet.open']) {
    const h = updateHarness({ controller: true, modal });
    await tick();
    h.change();
    assert.equal(h.state.reloads, 0, modal);
  }
});

test('sw-update: sessionStorage guard prevents a reload loop across pages', async () => {
  const store = new Map(), clock = { now: 1000000 };
  const a = updateHarness({ controller: true, store, clock });
  await tick(); a.change();
  assert.equal(a.state.reloads, 1);
  clock.now += 9999;
  const b = updateHarness({ controller: true, store, clock });
  await tick(); b.change();
  assert.equal(b.state.reloads, 0);
  clock.now += 1;
  const c = updateHarness({ controller: true, store, clock });
  await tick(); c.change();
  assert.equal(c.state.reloads, 1, 'a later, separate update may reload');
});

test('sw-update: checks for a new worker when the page becomes visible and on pageshow', async () => {
  const h = updateHarness({ controller: true });
  await tick();
  const start = h.state.updates;
  h.document.hidden = true;
  h.document.emit('visibilitychange');
  assert.equal(h.state.updates, start);
  h.document.hidden = false;
  h.document.emit('visibilitychange');
  assert.equal(h.state.updates, start + 1);
  h.window.emit('pageshow', { persisted: true });
  assert.equal(h.state.updates, start + 2);
});

function resumeHarness() {
  const APP = read('app.js');
  const document = listenerTarget(), window = listenerTarget();
  document.hidden = false;
  const lines = APP.split('\n').filter(l =>
    /^document\.addEventListener\('visibilitychange'/.test(l) && l.includes('onResumeSync') ||
    /^window\.addEventListener\('(pageshow|focus)'/.test(l) && l.includes('onResumeSync'));
  const state = { now: 100000, runs: 0, fail: false };
  const ctx = {
    document, window, APP_DEMO: false, _ptrBusy: false, _refreshing: false, _lastSyncAt: 100000,
    _currentUid: () => 'u1', _uiBusy: () => false, tryLockPhonePortrait() {}, console,
    Date: { now: () => state.now },
    refreshAppData: () => {
      state.runs++;
      ctx._refreshing = true;
      return Promise.resolve().then(() => { ctx._lastSyncAt = state.now; ctx._refreshing = false; });
    }
  };
  vm.createContext(ctx);
  vm.runInContext([extractFn('resumeSyncDue'), extractFn('onResumeSync'),
    APP.match(/const RESUME_SYNC_MS=\d+;/)[0], ...lines,
    'globalThis.__ms=RESUME_SYNC_MS;'].join('\n'), ctx);
  return { ctx, document, window, state };
}

test('resume sync: 5 second cooldown; focus and visibilitychange sync without double-firing', async () => {
  const h = resumeHarness();
  assert.equal(h.ctx.__ms, 5000);
  h.state.now += 4999;
  h.window.emit('focus');
  h.document.emit('visibilitychange');
  assert.equal(h.state.runs, 0);

  h.state.now += 1;
  h.window.emit('focus');
  h.document.emit('visibilitychange');
  assert.equal(h.state.runs, 1, 'simultaneous focus and visibilitychange sync once');
  await tick();
  h.window.emit('focus');
  assert.equal(h.state.runs, 1, 'cooldown starts again after the sync');

  h.state.now += 5000;
  h.document.hidden = true;
  h.document.emit('visibilitychange');
  assert.equal(h.state.runs, 1);
  h.document.hidden = false;
  h.document.emit('visibilitychange');
  assert.equal(h.state.runs, 1 + 1);
  await tick();

  h.state.now += 5000;
  h.window.emit('focus');
  assert.equal(h.state.runs, 3);
});

test('resume sync: bfcache pageshow forces a sync past the cooldown; a normal pageshow does not', async () => {
  const h = resumeHarness();
  h.window.emit('pageshow', { persisted: false });
  assert.equal(h.state.runs, 0);
  h.state.now += 100;
  h.window.emit('pageshow', { persisted: true });
  assert.equal(h.state.runs, 1);
  await tick();
  h.ctx.APP_DEMO = true;
  h.window.emit('pageshow', { persisted: true });
  assert.equal(h.state.runs, 1, 'demo never reads Firestore');
});

test('refresh re-reads wheels, trades, optlegs and spreads from the Firestore server and re-renders', async () => {
  const listened = [], rendered = [];
  const db = { wheels: [], trades: [], opts: [], spreads: [] };
  const ctx = {
    db, APP_DEMO: false, _refreshing: false, _lastSyncAt: 0, _fsDb: {}, _fsUnsubs: [],
    optDemo: false, _optMarksAt: 0, _wheelMarksAt: 0, console, Date, Promise, setTimeout, clearTimeout,
    _currentUid: () => 'u1', ensureFirestore() {},
    collection: (_db, ...parts) => parts.join('/'),
    onSnapshot(q, opts, next) {
      listened.push(q);
      assert.equal(opts.includeMetadataChanges, true);
      const name = q.split('/').pop();
      next({ metadata: { fromCache: true }, docs: [{ data: () => ({ id: 'stale-' + name }) }] });
      next({ metadata: { fromCache: false }, docs: [{ data: () => ({ id: 'server-' + name }) }] });
      return () => {};
    },
    render() { rendered.push(JSON.parse(JSON.stringify(db))); },
    showOnboardingIfNeeded() { throw new Error('refresh must not show onboarding'); }
  };
  vm.createContext(ctx);
  vm.runInContext(['async ' + extractFn('refreshAppData'), 'async ' + extractFn('loadDBFromFirestore'), extractFn('listenServer')].join('\n'), ctx);
  const r = await ctx.refreshAppData({ forcePrices: false, silent: true });
  assert.equal(r.ok, true);
  assert.deepEqual(listened.sort(), ['optlegs', 'spreads', 'trades', 'wheels'].map(n => 'users/u1/' + n).sort());
  assert.ok(rendered.length >= 1);
  assert.deepEqual(rendered[0], {
    wheels: [{ id: 'server-wheels' }], trades: [{ id: 'server-trades' }],
    opts: [{ id: 'server-optlegs' }], spreads: [{ id: 'server-spreads' }]
  });
});
