'use strict';
/**
 * The Stremio app's main.js on a stand-in head unit: it starts, draws, routes the sound to the speakers while a film plays and gives them back when paused, goes
 * over the whole screen, and the steering wheel skips. (After clucraft/jellyfin-idrive's test, MIT.)
 * Run: node -r ./tools/node8_shim.js test/stremio_main.test.js
 */
const path = require('path'), fs = require('fs'), os = require('os'), Module = require('module'), EventEmitter = require('events');
const R = path.join(__dirname, '..'), APP = path.join(R, 'apps', 'aref_stremio'), KIT = path.join(R, 'kit', 'runtime'), VIDEO = '/dev/shm/mgu-video-aref-stremio';
let bad = 0; const ok = (c, n, m) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (m !== undefined ? '  (' + m + ')' : '')); if (!c) bad++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const movie = { key: 'm~movie~tt5', type: 'movie', title: 'A film', duration: 6000, viewOffset: 900, viewCount: 0 }, asked = [];
const st = { version: '0.1.0', uplink: { online: true }, account: { user: 'Aref' }, client: { state: 'connected' }, signin: { profiles: null }, playback: { state: 'idle', item: null }, log: [] };
function ask(m) {
    asked.push(m);
    if (m.cmd === 'home') return Promise.resolve({ sections: [], deck: [movie], recent: [], label: 'x' });
    if (m.cmd === 'play') st.playback = { state: 'playing', item: movie, pos: 900, posAt: Date.now(), duration: 6000, video: { w: 1920, h: 800 }, tracks: [], subs: [], audio: null, subtitle: null, cues: { gen: 1, n: 0 } };
    if (m.cmd === 'pause') st.playback.state = 'paused'; if (m.cmd === 'resume') st.playback.state = 'playing'; if (m.cmd === 'stop') st.playback = { state: 'idle', item: null };
    return Promise.resolve(m.cmd === 'art' ? { none: true } : JSON.parse(JSON.stringify(st)));
}
class Gpu extends EventEmitter {
    constructor() { super(); this.ready = true; this.native = true; this.touch = true; this.info = { video: true, touch: true, controller: true }; this.visible = true; this.videos = []; this.frames = 0; this.waiting = false; }
    connect() { setImmediate(() => this.emit('ready')); return this; } place() {} claim() {} grab() {} close() {} show(v) { this.visible = !!v; } video(id, f) { this.videos.push([id, f]); return true; } frame() { this.frames++; } reconnect() { this.made = (this.made || 0) + 1; this.emit('close'); setImmediate(() => this.emit('ready')); return true; }
}
let impl = null; const full = [], load = Module._load, resolve = Module._resolveFilename;
Module._resolveFilename = function (q, p) { const k = /^\.\/kit\/([\w-]+)$/.exec(q); return resolve.apply(this, k ? [path.join(KIT, k[1] + '.js')].concat([].slice.call(arguments, 1)) : arguments); };
Module._load = function (q, p) { if (p && String(p.filename).indexOf(APP) === 0) { if (q === './kit/mgu') return { run(i) { impl = i; } }; if (q === './kit/renderd') return { RenderClient: class extends Gpu { constructor() { super(); full.push(this); } } }; if (q === './svc') return { ask }; } return load.apply(this, arguments); };
const stat = fs.statSync; let film = false;
fs.statSync = function (p) { if (p === VIDEO) { if (!film) throw Object.assign(new Error('ENOENT'), { code: 'ENOENT' }); return { ino: 77 }; } return stat.apply(fs, arguments); };
(async () => {
    const err = [], log = { info() {}, debug() {}, warn(s) { err.push('W ' + s); }, error(s) { err.push('E ' + s); } }, vals = { motion: false, quality: 'auto', autoplay: true, wheel: true, gain: '6', signout: 'no', who: 'no', subs: true }, on = [];
    const watched = {}, calls = [], sets = []; let vis = true, volume = null; let mains = [], id = 41;
    const signals = { watch(i, n, h) { watched[i] = h; return Promise.resolve({ available: true }); }, proxy: (i) => Promise.resolve({ iface: i }), set(p, f, v) { sets.push(v.controlTouchActiveFrontSide); return Promise.resolve(); }, on(p, n, f) { if (n === 'volumeChanged') volume = f; return Promise.resolve(); }, call(p, m, a) { calls.push({ m, a }); if (m === 'getListMainConnections') return Promise.resolve(mains.slice()); if (m === 'connect') { mains.push({ mainConnectionID: ++id, sourceID: a.sourceID, sinkID: a.sinkID }); return Promise.resolve({ amError: 'E_OK', mainConnectionID: id }); } if (m === 'disconnect') mains = mains.filter((c) => c.mainConnectionID !== a.mainConnectionID); return Promise.resolve({ amError: 'E_OK' }); } };
    const record = require(path.join(KIT, 'record')), gpu = new Gpu(), PL = { x: 0, y: 0, w: 1920, h: 720, full: true, scale: 1.165, ox: 70, oy: 51, extra: 49 }, clicks = {}; let loop, back, cv0;
    const ctx = { log, signals, dataDir: fs.mkdtempSync(path.join(os.tmpdir(), 'stremio-main-')), settings: { get: (k) => vals[k], set(k, v) { vals[k] = v; on.forEach((f) => f(k, v)); }, onChange(f) { on.push(f); } },
        ui: { onClick(n, f) { clicks[n] = f; }, isVisible: (n) => n === 'MAIN' && vis, hasFocus: () => true, onVisible() {}, image(n, cv) { cv0 = cv; return Promise.resolve(); } }, display: { gpu, place: PL, closeSheet() {}, _syncVisible() { gpu.visible = true; } },
        canvas(w, h) { const cv = new record.Recorder(w, h, { textScale: PL.scale }); cv.place = PL; cv.own = true; cv.extra = PL.extra; cv.chrome = null; return cv; }, loop(n, fps, f) { loop = f; return { stop() {} }; }, theme: () => ({}), hideButton() {}, onTouch() {}, onBack(f) { back = f; }, onScroll() {} };
    require(path.join(APP, 'main.js')); await impl.start(ctx);
    const frames = async (ms) => { const t = Date.now() + ms; while (Date.now() < t) { await loop(); await sleep(50); } };
    watched['de.bmw.infotainment.vehicle.Vehicle2'].statusCarSpeed2({ speedVehicleCentreOfGravity: 0 }); watched['de.bmw.infrastructure.VehicleInformation'].statusGearboxDrive({ statusActualStageDrive: 'P' });
    await frames(1800);
    const deck = cv0.targets.filter((t) => /^deck_/.test(t.key))[0]; ok(!!deck, 'starts and draws the home page'); ok(asked.some((m) => m.cmd === 'prefs' && m.subs === true), 'the settings go to the service');
    film = true; deck.run(); await frames(1500);
    ok(full.length === 2 && full[0].frames > 3 && !gpu.visible && full[0].videos[0][1] === VIDEO, 'the player is over the whole screen, with the film\'s picture');
    const c = calls.filter((x) => x.m === 'connect')[0]; ok(c && c.a.sourceID === 287 && c.a.sinkID === 1024, 'the sound goes to the speakers');
    const w = watched['de.bmw.infotainment.controlelements.SteeringWheelPushButton'].statusSearchSwitch1; w({ operationPushButtonAudioAutomaticTuningSteeringWheel: 'X_SKIP_RECHTS' }); w({ operationPushButtonAudioAutomaticTuningSteeringWheel: 'KEINE_AKTION' }); await frames(200);
    const sk = asked.filter((m) => m.cmd === 'seek')[0]; ok(sk && sk.pos >= 929 && sk.pos <= 934, 'the steering wheel skips 30 s', sk && sk.pos);
    clicks.BTN_PLAYPAUSE(); await frames(1500); ok(mains.length === 0, 'paused: the speakers are given back'); clicks.BTN_PLAYPAUSE(); await frames(1500); ok(mains.length === 1, 'playing again: asked for again');
    // the touch surface: on while the app shows; the pointer over the film, a click on the play button
    ok(sets[0] === 'TOUCH_AKTIV', 'the touch surface is asked for'); const P = watched['de.bmw.infotainment.ControllerElements'].ZBETouchFrontSide, F = (x, y) => P({ statusSystemModeFrontSide: 3, touchCoordinatesX1FrontSide: x, touchCoordinatesY1FrontSide: y });
    await frames(400); const pv = full[1], b0 = pv.frames, t0 = Date.now(); let first = null; for (let i = 0; i < 25; i++) { F(200, 200 + i * 3); F(200, 200 + i * 3); if (first === null && pv.frames > b0) first = i; await sleep(20); } const b1 = pv.frames; F(0, 0); ok(b1 - b0 >= 23 && first <= 1 && pv.visible, 'the pointer has its own layer: a frame each step, from the first', (b1 - b0) + ' frames in ' + (Date.now() - t0) + ' ms');
    ok(pv.made >= 1, 'its layer is made over the others'); await sleep(300);
    { const sent = full[0].frames; asked.length = 0; for (let i = 0; i < 20; i++) { F(200 + i * 3, 300); await sleep(10); } F(0, 0); ok(full[0].frames - sent <= 3, 'the film\'s page is not drawn again for it', full[0].frames - sent); }
    volume({ sinkID: 1, volume: 20 }); const S0 = full[0].frames; volume({ sinkID: 1, volume: 24 }); volume({ sinkID: 1024, volume: 3 }); await frames(400); ok(full[0].frames - S0 >= 5, 'the volume shows while it is turned');
    asked.length = 0; vis = false; await frames(2300); ok(asked.some((m) => m.cmd === 'pause') && mains.length === 0 && sets[sets.length - 1] === 'TOUCH_NICHT_AKTIV', 'left the app: the film pauses, the speakers and the touch surface are given back', asked.map((m) => m.cmd).join() + ' ' + mains.length + ' ' + sets.join()); ok(!pv.visible, '...and the pointer is gone'); await sleep(50);
    vis = true; await frames(900); ok(st.playback.state === 'paused' && sets[sets.length - 1] === 'TOUCH_AKTIV', 'back: it waits where it was'); clicks.BTN_PLAYPAUSE(); await frames(1300); ok(mains.length === 1, 'and goes on with a press');
    back(); await frames(700); ok(gpu.visible, 'back: the page is there again'); clicks.BTN_STOP(); await frames(1300); ok(mains.length === 0, 'stopped: the speakers are given back');
    ok(!err.filter((e) => e[0] === 'E').length, 'no errors', err.join(' | ').slice(0, 300));
    console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(e.stack); process.exit(1); });
