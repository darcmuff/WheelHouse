// extract.js — pulls named functions and consts out of app/index.html so tests
// always run against the LIVE code, never a stale copy.
const fs = require('fs');
const path = require('path');

const APP_DIR = path.join(__dirname, '..', 'app');
const INDEX_SRC = fs.readFileSync(path.join(APP_DIR, 'index.html'), 'utf8');
const APPJS_SRC = fs.existsSync(path.join(APP_DIR, 'app.js')) ? fs.readFileSync(path.join(APP_DIR, 'app.js'), 'utf8') : '';
const SRC = INDEX_SRC + '\n' + APPJS_SRC;

// Extract a `const NAME = ...;` declaration (single statement, may span lines)
function extractConst(name) {
  const re = new RegExp(`const ${name}\\s*=[\\s\\S]*?;\\n`);
  const m = SRC.match(re);
  if (!m) throw new Error(`const ${name} not found in app/index.html or app/app.js`);
  return m[0];
}

const WHEEL_NORM_BUNDLE = ['walkLegPairs', 'normWheelShortStcClosers', 'capturedCellHtml', 'openCapturedHtml'];
const WHEEL_NORM_FN = new Set(['realisedPremium', 'wheelSellOutcomes', 'wheelCloseSlices', 'wheelCapturedOnClose', 'wheelRemainLabel', 'wheelListCells']);
const WHEEL_AROC_BUNDLE = [
  'walkLegPairs',
  'normWheelShortStcClosers',
  'daysBetweenUTC',
  'wheelPeakCapital',
  'wheelCycleEndDate',
];
const WHEEL_AROC_FN = new Set(['calcAROC', 'cycleReturn', 'calcTradeROC']);

function extractFnBody(name) {
  const i = SRC.indexOf(`function ${name}(`);
  if (i < 0) throw new Error(`function ${name} not found in app/index.html or app/app.js`);
  let j = SRC.indexOf('{', i), depth = 0, k = j;
  for (;;) {
    const c = SRC[k];
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) break; }
    k++;
  }
  return SRC.slice(i, k + 1);
}

// Extract a `function name(...){...}` by brace-matching from the opening brace
function extractFn(name) {
  if (WHEEL_NORM_FN.has(name)) {
    return WHEEL_NORM_BUNDLE.map(extractFnBody).join('\n') + '\n' + extractFnBody(name);
  }
  if (WHEEL_AROC_FN.has(name)) {
    return WHEEL_AROC_BUNDLE.map(extractFnBody).join('\n') + '\n' + extractFnBody(name);
  }
  return extractFnBody(name);
}

const LEDGER_SRC = fs.readFileSync(path.join(__dirname, '..', 'app', 'ledger.js'), 'utf8');

// Build an isolated sandbox containing the requested pieces plus any stubs
function load(pieces, stubs = '') {
  const code = stubs + '\n' + LEDGER_SRC + '\n' + pieces.map(p =>
    p.kind === 'const' ? extractConst(p.name) : extractFn(p.name)
  ).join('\n');
  const exportNames = pieces.filter(p => p.kind === 'fn').map(p => p.name);
  const factory = new Function(code + `\nreturn {${exportNames.join(',')},OT_LEDGER};`);
  return factory();
}

function withLedger(src) {
  return LEDGER_SRC + '\n' + src;
}

module.exports = { load, extractFn, extractConst, withLedger, LEDGER_SRC };

const LEAP_CAMP_FNS = [
  'leapLot','leapLotsFrom','leapRunLots','leapTimeValueLeft','leapDteState',
  'leapCampaignStripOn','leapCampaign','leapSyncFromLots','leapApplyBuy','leapApplySell',
  'leapBuyPreview','leapSellPreview','leapPnlNowHtml','leapRealisedSubHtml','leapFactsHtml',
  'leapRecoverHtml','leapCloseDateLabel','leapClosedSummary','leapClosedFactsHtml','leapLotsHealth','leapLotsHealthHtml','leapDotEvents','leapDotsHtml','leapBreakHtml','leapEditIsTypoOnly',
  'leapTrancheRows','leapTranchesItemHtml','leapTranchesPanelHtml','leapTranchesClose','leapTranchesOpenFrom'
];
function leapCampSrc(){ return 'var _trOpen=null,_trBound=false;\n'+LEAP_CAMP_FNS.map(extractFn).join('\n'); }
module.exports.leapCampSrc = leapCampSrc;
module.exports.LEAP_CAMP_FNS = LEAP_CAMP_FNS;
