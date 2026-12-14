// Car Hub on this machine: the staged install (tools/hub_stage.py) started with a stand-in car (no SDK, no signals,
// no cluster renderer). Draws the tiles and each app's page into /tmp/hubshots, and reports each app's start.
const fs = require('fs'), path = require('path'), Module = require('module');
const STAGE = process.argv[2] || '/tmp/hubstage', JS = path.join(STAGE, 'javascript'), KIT = path.join(JS, 'kit');
const { Recorder, play } = require(path.join(KIT, 'record'));
const { Canvas } = require(path.join(KIT, 'canvas'));
const themes = require(path.join(KIT, 'themes'));
const OUT = '/tmp/hubshots'; fs.mkdirSync(OUT, { recursive: true });
const spec = JSON.parse(fs.readFileSync(path.join(KIT, 'app-spec.json'), 'utf8'));
const logs = [];
const log = { info: (m) => logs.push('I ' + m), warn: (m) => logs.push('W ' + m), error: (m, e) => logs.push('E ' + m + (e ? ' ' + (e.stack || e).toString().split('\n').slice(0, 2).join(' | ') : '')), debug() {} };
const values = {}, listeners = [];
(spec.settings || []).forEach((s) => { values[s.key] = s.default; });
const settings = { schema: spec.settings || [], values, get: (k) => values[k], set: (k, v) => { values[k] = v; listeners.forEach((f) => f(k, v)); }, onChange: (f) => listeners.push(f),
  cycle: (k) => {}, display: (k) => String(values[k]), item: (k) => (spec.settings || []).find((s) => s.key === k) };
const loops = {}, images = {}, clicks = {}, vis = [];
const dataDir = fs.mkdtempSync('/tmp/hubdata-');
const ctx = {
  app: {}, spec, dataDir, settings, log, display: { canvas() {}, sheet: null, openSheet: () => false, closeSheet() {} },
  signals: { watch: () => Promise.resolve({ available: false, error: 'PC' }), loadConfig: () => { throw new Error('PC'); }, proxy: () => Promise.reject(new Error('PC')), on: () => Promise.resolve(), onAvailable: () => Promise.resolve() },
  theme: () => themes.theme(values.theme), setTheme(fn) { this._theme = fn; },
  canvas: (w, h) => { const r = new Recorder(w, h); r.own = true; r.place = { scale: 1.165, ox: 70, oy: 36, full: true }; r.extra = 53; r.chrome = { tabs: null }; r.target = () => r; return r; },
  hideButton() {}, onTab() {}, onTap(fn) { ctx._tap = fn; }, onTouch(fn) { ctx._touch = fn; }, onBack() {}, onScroll() {}, onLayout() {}, onShutdown() {}, sheet: () => false,
  controller: { grab() {}, onInput() {} },
  widget: { loop() {}, set() {}, onChange() {}, active: () => false, onTap() {} },
  loop: (name, fps, fn) => { loops[name] = fn; return { stop() {}, kick() {} }; },
  ui: { onClick: (b, fn) => { clicks[b] = fn; }, text: () => Promise.resolve(), visible: () => Promise.resolve(), open: () => Promise.resolve(), close: () => Promise.resolve(),
    isVisible: () => true, onVisible: (fn) => vis.push(fn), comp: () => ({}), image: (n, cv) => { images[n] = cv; return Promise.resolve(); }, timing: { png: 0, push: 0 } },
};
// the staged kit's mgu.js (it needs BMW's SDK) as a stand-in that starts the hub with ctx
const fakeMgu = path.join(KIT, 'mgu.js');
let hubStart = null;
const orig = Module._load;
Module._load = function (req, parent) {
  const res = (() => { try { return Module._resolveFilename(req, parent); } catch (e) { return null; } })();
  if (res === fakeMgu) return { run: (impl) => { hubStart = impl.start(ctx); return hubStart; }, log, SPEC: spec, Settings: function () {} };
  return orig.apply(this, arguments);
};
const shot = async (name) => {
  await loops.MAIN();
  const rec = images.MAIN_GFX; const cv = new Canvas(rec.w, rec.h + (rec.extra || 0));
  play(rec.words(), cv); fs.writeFileSync(path.join(OUT, name + '.png'), cv.png(6));
};
(async () => {
  require(path.join(JS, 'app.js'));
  await hubStart; const api = await ctx.hubStarted;
  await new Promise((r) => setTimeout(r, 500));
  await shot('00-tiles');
  for (const m of api.mods) {
    api.open(m.id); await new Promise((r) => setTimeout(r, 300));
    try { await shot(m.id); } catch (e) { logs.push('E shot ' + m.id + ': ' + e.message); }
  }
  // Settings in each app opens that app's own settings (Dec 7: the kit's second handler closed them at once)
  const sheets = [];
  ctx.display.openSheet = (sh) => { ctx.display.sheet = sh; sheets.push(sh); return true; };
  ctx.display.closeSheet = () => { ctx.display.sheet = null; };
  for (const m of api.mods) {
    api.open(m.id); ctx.display.sheet = null;
    if (clicks.BTN_SETTINGS) await clicks.BTN_SETTINGS({});
    const sh = ctx.display.sheet;
    console.log((sh && sh.settings ? 'ok   ' : 'FAIL ') + m.id + ': Settings opens ' + (sh ? JSON.stringify(sh.title || '') : 'nothing'));
    if (sh) { const set = m.settings; const k = set && set.schema && set.schema[0] && set.schema[0].key; if (k) { const v0 = set.get(k); set.set(k, v0); console.log('     ' + m.id + ': ' + set.schema.length + ' settings, ' + k + ' = ' + JSON.stringify(v0) + ' (hub key ' + JSON.stringify(values[m.id + '__' + k]) + ')'); } }
  }
  api.open(null);
  console.log(api.mods.map((m) => m.id + ': ' + (m.error ? 'ERROR ' + m.error : m.started ? 'started' : 'starting') + (m.loop ? ', has a page' : '')).join('\n'));
  console.log('settings files:', fs.readdirSync(dataDir).join(' '));
  console.log(logs.filter((l) => /^(E|W)|hub:/.test(l)).slice(0, 30).join('\n'));
  process.exit(0);
})().catch((e) => { console.error(e.stack); process.exit(1); });
