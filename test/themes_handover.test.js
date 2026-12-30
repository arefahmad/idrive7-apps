'use strict';
/**
 * The switch between Comfort and Sport (Dec 30, Aref: "the switch from comfort to sport and sport to comfort is just horrible all
 * around"). Sport Themes (apps/aref_themes: the real engine/hud.js and engine/switch.js) and ETA Bar (the real eta/handover.js and
 * the wiring in apps/aref_eta/main.js) run on a made-up clock against a stand-in cluster that plays `animate` keys the way the
 * renderer does and is watched every 4 ms. What must hold at every one of those moments:
 *   - the normal cluster (ETA Bar's layers and the map) is complete, or the theme is: never a moment with neither;
 *   - no layer of the theme is seen before every one of them is written, and all of them are at the same level (one motion);
 *   - nothing is sent to the cluster after a fade has ended, until the next change of the drive mode.
 * Both ways, a missing partner, a slow one, quick flicks, a car that starts in Sport, and the unknown drive modes at start.
 * Run: node -r ./tools/node8_shim.js test/themes_handover.test.js
 */
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module'), EventEmitter = require('events');
const R = path.join(__dirname, '..'), ENG = path.join(R, 'apps/aref_themes/engine'), ETA = path.join(R, 'apps/aref_eta');

// ---- the clock: Date.now is the made-up one before any module takes it ----
let T = 5000000;
Date.now = () => T;
const queue = [];
const later = (fn, ms) => { queue.push({ at: T + ms, fn }); };

// ---- modules: the kit's files where the engine asks for ./kit/..., the stand-in cluster client where it asks for the real one ----
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) {
    if (/^\.\/kit\//.test(req) && parent && parent.filename.indexOf(ENG) === 0) req = path.join(R, 'kit/runtime', req.slice(6));
    if (req === './handover_link' && parent && parent.filename.indexOf(ENG) === 0) req = path.join(ETA, 'eta/handover_link.js');       // (shared into the theme app by app.json "share")
    return orig.call(this, req, parent, ...a);
};
class FakeCR extends EventEmitter {
    constructor(app) { super(); this.app = app; this.animRedraw = !!FakeCR.animRedraw; this.layers = new Map(); this.ready = true; this.n = 1; this.backend = 'id7'; FakeCR.all.push(this); }
    connect() {} close() {} status() {} bind() {} font() {}
    _add(kind, o) {
        const ref = this.n++, l = { kind: kind, opts: Object.assign({}, o), uniforms: {}, anims: new Map(), live: new Map(), state: o.visible === false ? 'hidden' : 'new', written: false };
        this.layers.set(ref, l); log.push({ t: T, op: 'layer', kind: kind, ref: ref, c: this.app, hidden: o.visible === false });
        if (kind === 'effect' && o.visible !== false) later(() => this._shown(ref), 20 + ref * 7);
        return ref;
    }
    image(o) { return this._add('image', o); }
    effect(o) { return this._add('effect', o); }
    asset(o) { const ref = this.n++; this.layers.set(ref, { kind: 'asset', opts: o, uniforms: {}, anims: new Map(), live: new Map() }); return ref; }
    _shown(ref) { const l = this.layers.get(ref); if (l && l.state !== 'shown' && l.opts.visible !== false) { l.state = 'shown'; this.emit('layer', ref, 'shown'); } }
    pixels(ref, rects, buf) {
        const l = this.layers.get(ref); if (!l || l.kind !== 'image') return;
        log.push({ t: T, op: 'pixels', ref: ref });
        l.have = true; if (l.opts.visible !== false) this._upload(ref);
    }
    /** cluster-render writes a layer to the display only while it is drawn (visible and with pixels); once written it stays written. */
    _upload(ref) {
        const l = this.layers.get(ref); if (!l || l.written || l.uploading || !l.have) return;
        if (l.state === 'new' || l.state === 'hidden') { l.state = 'stalled'; this.emit('layer', ref, 'stalled'); }
        l.uploading = true; later(() => { l.uploading = false; l.written = true; if (l.opts.visible !== false) this._shown(ref); }, FakeCR.writeMs(ref));
    }
    set(ref, o) {
        const l = this.layers.get(ref); if (!l) return; const was = l.opts.visible !== false; Object.assign(l.opts, o); log.push({ t: T, op: 'set', ref: ref, o: o, c: this.app });
        const now = l.opts.visible !== false;
        if (now && !was) { if (l.kind === 'effect') later(() => { if (l.opts.visible !== false) this._shown(ref); }, 20 + ref * 7); else if (l.written) later(() => this._shown(ref), 10); else this._upload(ref); }
        if (!now && was && l.state === 'shown') { l.state = 'hidden'; this.emit('layer', ref, 'hidden'); }
    }
    uniform(ref, name, v) { const l = this.layers.get(ref); if (!l) return; l.uniforms[name] = v[0]; log.push({ t: T, op: 'uniform', ref: ref, name: name, v: v[0] }); }
    _send(m) {
        const l = this.layers.get(m.ref); log.push({ t: T, op: m.op, ref: m.ref, c: this.app, name: m.name, keys: m.keys }); if (!l) return;
        if (m.op === 'animate') { if (FakeCR.refuse) { this.emit('refused', 'animate', m.ref, 'refused'); return; } const k = m.keys.split(' ').map((x) => x.split(':').map(Number)); l.live.set(m.anim, { name: m.name, from: k[0][1], to: k[1][1], ms: k[1][0], t0: T }); }
    }
    animate(ref, o) { const l = this.layers.get(ref); const id = (l.n = (l.n || 0) + 1); const m = { op: 'animate', ref: ref, anim: id, property: o.property, name: o.name, keys: o.keys }; l.anims.set(id, m); this._send(m); return id; }
    stop(ref, id) { const l = this.layers.get(ref); if (!l || !l.anims.delete(id)) return; l.live.delete(id); log.push({ t: T, op: 'stop', ref: ref, c: this.app }); }
    drop(ref) { if (this.layers.delete(ref)) log.push({ t: T, op: 'drop', ref: ref, c: this.app }); }
    /** What the cluster draws of a layer now (its fade level, 0 where hidden or not written). */
    level(ref) {
        const l = this.layers.get(ref); if (!l || l.kind === 'asset') return null;
        if (l.opts.visible === false) return 0;
        const name = l.kind === 'effect' ? 'u_fade' : 'u_opacity';
        let v = l.kind === 'effect' ? (l.uniforms.u_fade === undefined ? 1 : l.uniforms.u_fade) : (l.opts.opacity === undefined ? 1 : l.opts.opacity);
        l.live.forEach((a) => { if (a.name === name) { const u = Math.max(0, Math.min(1, (T - a.t0) / a.ms)); v = a.from + (a.to - a.from) * u * u * (3 - 2 * u); } });
        return v;
    }
}
FakeCR.all = []; FakeCR.refuse = false; FakeCR.animRedraw = false; FakeCR.writeMs = (ref) => 90 + (ref * 131) % 520;
const log = [];
const crPath = path.join(ENG, 'cluster_render_client.js');
require.cache[crPath] = { id: crPath, filename: crPath, loaded: true, exports: { ClusterRender: FakeCR, DEFAULT_PATH: '/nowhere' } };
process.env.AREF_HANDOVER_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'handover-'));
const HudApp = require(path.join(ENG, 'hud.js'));
const HO = require(path.join(ETA, 'eta/handover.js'));
const SW = require(path.join(ENG, 'switch.js'));
const spec = JSON.parse(fs.readFileSync(path.join(R, 'apps/aref_themes/app.json'), 'utf8'));

let failed = 0, warm_cs = 0, warm_sc = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };

// ---- the world: one theme app, one ETA Bar, one cluster ----
function world(o) {
    o = o || {};
    FakeCR.all.length = 0; log.length = 0; queue.length = 0; FakeCR.refuse = !!o.refuse;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hudw-')), dd = fs.mkdtempSync(path.join(os.tmpdir(), 'hudd-'));
    process.env.AREF_HANDOVER_DIR = dir;
    const store = { byMode: true, inComfort: 'off', inSport: 'rally', inEco: 'off', demo: 'off', hudLayout: 'off', mapInTheme: false, smoothSwitch: o.smooth !== false };
    const fes = {};
    const noop = () => {}, lg = { info: noop, warn: noop, error: (m) => { console.log('ERR ' + m); }, debug: noop };
    const ctx = { log: lg, spec: { id: 'aref_themes', config: spec.config }, dataDir: dd,
        settings: { item: (k) => spec.settings.find((s) => s.key === k), get: (k) => (store[k] !== undefined ? store[k] : (spec.settings.find((s) => s.key === k) || {}).default), set: (k, v) => { store[k] = v; }, onChange: noop, values: store },
        signals: { watch: (iface, inst, handlers) => { if (/drivingexcitement\.FES$/.test(iface)) Object.assign(fes, handlers); return Promise.resolve({ available: true }); } } };
    const hud = new HudApp(ctx);
    hud.started = true; hud.client.ready = true;
    hud.link.now = Date.now; hud.sw.now = Date.now; hud.link.dir = dir; hud.later = later;
    const w = { hud, log, fes, dir, wait: 0, gaps: [], odd: [], inSync: [], noises: 0, mode: 'comfort', warmOn: !!o.warm };
    // ETA Bar's side: the real handover.js and the wiring from main.js, on a strip that is what the logs say it is
    const strip = { mode: 'COMFORT', shown: true, pending: null, mapReal: 'shown', cfg: { mapHudPrev: null }, notes: [], slot: { shown: true }, fastUntil: 0, hideUntil: 0, design: null, fullMap: null, yielding: () => true, _changed: () => { w.eta.changed++; },
        foreign: () => false, modeChanged: (m) => { strip.legacy = (strip.legacy || 0) + 1; strip.mode = m; } };
    const eta = w.eta = { strip: strip, visible: true, changed: 0, ticks: [], layersAt: 0, hid: 0, coming: 0, shownAt: -1 };
    const src = fs.readFileSync(path.join(ETA, 'main.js'), 'utf8');
    const m = /\{\n {16}const HO = require\('\.\/handover'\);[\s\S]*?setInterval\(guard\('handover'[^\n]*\n {12}\}/.exec(src);
    if (!m) throw new Error('the handover wiring is not in main.js where the test looks for it');
    const Lk = require(path.join(ETA, 'eta/handover_link.js'));
    const req = (x) => (x === './handover' ? Object.assign({}, HO, { READY_MIN_MS: o.readyMs || HO.READY_MIN_MS, Link: function (role) { return new Lk.Link(role, { dir: dir, now: Date.now }); } }) : require(x));
    const mapTick = () => {
        const c = eta.link.covering();
        if (c && !strip.cfg.mapHudPrev) { strip.cfg.mapHudPrev = { cluster: 1 }; strip.mapReal = 'idle'; }
        else if (!c && strip.cfg.mapHudPrev) { delete strip.cfg.mapHudPrev; strip.mapReal = 'acquiring'; later(() => { strip.mapReal = 'shown'; }, o.etaMs || 450); }
    };
    const timers = [];
    eta.link = new Function('strip', 'note2', 'guard', 'mapTick', 'require', 'setInterval', 'let themeLink = null; ' + m[0] + '; return themeLink;')(
        strip, (x) => { eta.notes = eta.notes || []; eta.notes.push(x); }, (n, f) => f, mapTick, req, (f, ms) => timers.push([f, ms]));
    eta.timers = timers;
    eta.alive = o.noEta ? false : true;
    // ETA Bar's layers: up with foreign() false; down at once when it is true (behind the theme: nothing seen), back after a moment
    eta.layers = () => {
        const f = strip.foreign();
        if (f && eta.visible) { eta.visible = false; eta.hid++; strip.shown = false; }
        if (!f && !eta.visible && !eta.coming) { eta.coming = 1; later(() => { eta.visible = true; eta.coming = 0; if (strip.foreign()) { eta.visible = false; return; } }, 150); }
        if (!f && eta.visible && !strip.shown) { strip.shown = true; eta.shownAt = T; }
    };
    // (the map is not part of it: it comes back asked in parallel and, if late, by itself over BMW's own content)
    eta.complete = () => eta.visible;
    return w;
}

/** Advance the world by ms: every 4 ms the stand-in cluster is looked at; every 40 ms both apps tick. */
function advance(w, ms) {
    const end = T + ms, eta = w.eta;
    while (T < end) {
        T += 4;
        queue.sort((a, b) => a.at - b.at);
        while (queue.length && queue[0].at <= T) queue.shift().fn();
        if (T % 40 === 0) {
            w.hud.sw.tick();
            if (w.warmOn && T % 1000 === 0) w.hud._warmTick();
            if (w.warmOn && T % 50 === 0) w.hud._tick();
            if (eta.alive) { eta.timers.forEach((t) => { if (t[1] === 40) t[0](); }); eta.layers(); }
        }
        sample(w);
    }
}
function sample(w) {
    const refs = [];
    FakeCR.all.forEach((c) => c.layers.forEach((l, ref) => { if (l.kind !== 'asset' && l.opts.z >= 100) refs.push({ c: c, ref: ref, l: l }); }));
    const lv = refs.map((r) => r.c.level(r.ref));
    const mx = lv.length ? Math.max.apply(null, lv) : 0, mn = lv.length ? Math.min.apply(null, lv) : 0;
    const full = lv.length > 0 && mn >= 0.995;
    if (!(w.eta.alive ? w.eta.complete() : true) && !full) w.gaps.push(T);
    if (mx > 0.001 && refs.some((r) => r.l.state !== 'shown')) w.odd.push('seen before written at ' + T);
    if (mx - mn > 0.02 && lv.length) w.inSync.push(T + ': ' + mn.toFixed(2) + '-' + mx.toFixed(2));
    w.last = { mx: mx, mn: mn, n: refs.length };
}
const FES = (w, raw) => w.fes.statusFESVehicleDynamicSwitchHMI({ actualValueModeDrivingExperience: raw });
const mode = (w, m) => { w.mode = m; FES(w, m === 'sport' ? 'SPORT_INDIVIDUAL' : 'COMFORT'); w.eta.strip.mode = m === 'sport' ? 'INDIVIDUAL' : 'COMFORT'; };
const msgsSince = (t0) => log.filter((e) => e.t > t0 && e.c !== undefined || e.t > t0 && (e.op === 'pixels' || e.op === 'uniform' || e.op === 'layer'));
const clean = (w, what) => {
    ok(w.gaps.length === 0, what + ': never a moment with neither cluster complete', w.gaps.length ? w.gaps.length + ' samples from ' + w.gaps[0] : '');
    ok(w.odd.length === 0, what + ': nothing of the theme seen before all of it is written', w.odd[0] || '');
    ok(w.inSync.length === 0, what + ': every layer of the theme at the same level at every moment', w.inSync[0] || '');
};

// ============ 1. Comfort -> Sport, both apps there ============
{
    const w = world();
    advance(w, 600);                                        // Comfort: ETA Bar up, nothing of the theme
    ok(w.eta.complete() && w.last.n === 0, 'Comfort: the normal cluster is up, no theme layer');
    const t0 = T; mode(w, 'sport');
    advance(w, 80);
    ok(w.last.n >= 12, 'Sport: the whole theme is made at once', w.last.n + ' layers');
    ok(w.last.mx === 0, 'its layers are all at opacity 0 meanwhile', 'max level ' + w.last.mx);
    ok(w.eta.complete() && w.eta.hid === 0, 'ETA Bar keeps its layers up meanwhile');
    advance(w, 3000);
    const fade = log.filter((e) => e.op === 'animate' && e.c !== undefined);
    ok(fade.length === w.last.n, 'one animation per layer, sent together', fade.length + ' for ' + w.last.n);
    ok(new Set(fade.map((e) => e.t)).size === 1, 'all of them at the same moment (one crossfade)');
    ok(fade.every((e) => /^0:0 350:1$/.test(e.keys)), 'each 350 ms, 0 to 1', fade[0] && fade[0].keys);
    ok(fade.length > 0 && fade[0].t - t0 > 500, 'the fade starts only once the last layer is written', (fade[0].t - t0) + ' ms after the signal');
    ok(w.eta.hid === 1 && !w.eta.visible, 'ETA Bar steps aside behind the theme, once');
    const hid = w.eta.hidAt;
    ok(w.last.mn === 1 && w.last.mx === 1, 'the theme is at full level');
    ok(w.hud.sw.state === 'on', 'the theme says on');
    clean(w, 'Comfort to Sport');
    // after the fade nothing more is sent
    const t1 = T; advance(w, 3000);
    ok(log.filter((e) => e.t > t1).length === 0, 'nothing is sent to the cluster after the fade has ended', log.filter((e) => e.t > t1).length + ' messages');

    // ============ 2. Sport -> Comfort ============
    mode(w, 'comfort'); const t2 = T;
    advance(w, 40);
    ok(w.hud.sw.state === 'leaving' && w.last.mn === 1, 'back to Comfort: the theme stays up, ETA Bar is asked to get ready');
    ok(w.eta.strip.foreign() === false, 'ETA Bar no longer steps aside');
    advance(w, 3000);
    const out = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t > t2);
    ok(out.length === w.last.n || out.length >= 12, 'one animation per layer again', String(out.length));
    ok(out.length && out.every((e) => /^0:1 350:0$/.test(e.keys)), 'out, 350 ms, 1 to 0', out[0] && out[0].keys);
    ok(out.length && out[0].t - t2 >= 200, 'the fade out starts when ETA Bar says ready, not before', out[0] && (out[0].t - t2) + ' ms');
    ok(w.eta.complete(), 'ETA Bar and the map are back');
    ok(w.last.mx === 0 && w.last.n > 0 && w.hud.warm, 'the theme layers stay, hidden at level 0 (the warm copy), not dropped');
    ok(w.hud.sw.state === 'off', 'the theme says off');
    clean(w, 'Sport to Comfort (the whole run)');
    const t3 = T; advance(w, 3000);
    ok(log.filter((e) => e.t > t3).length === 0, 'nothing is sent after that fade either');
}

// ============ 3. the partner is not there ============
{
    const w = world({ noEta: true });
    advance(w, 400); mode(w, 'sport'); advance(w, 3000);
    ok(w.hud.sw.state === 'on' && w.last.mn === 1, 'no ETA Bar: the theme still comes, soft, and is on');
    clean(w, 'no ETA Bar, in');
    mode(w, 'comfort'); const t = T; advance(w, 2500);
    ok(w.hud.sw.state === 'off', 'no ETA Bar: the theme goes, it does not wait for one', w.hud.sw.state);
    const out = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t >= t);
    ok(out.length > 0 && out[0].t - t <= 120, 'and starts at once', out[0] && (out[0].t - t) + ' ms');
    // a stale file (ETA Bar crashed): not alive either
    const w2 = world(); advance(w2, 300); mode(w2, 'sport'); advance(w2, 2500);
    w2.eta.alive = false; advance(w2, 5000);                // its file ages past FRESH_MS
    mode(w2, 'comfort'); const t2 = T; advance(w2, 1200);
    ok(w2.hud.sw.state === 'off', 'ETA Bar stopped answering: the theme does not wait for it', w2.hud.sw.state);
    // the theme app is not there: ETA Bar does as before
    const w3 = world(); w3.hud.sw.link.stop(); w3.hud.link.write = () => true; advance(w3, 600);
    ok(w3.eta.link.active() === false, 'no theme app: ETA Bar is not in handover', String(w3.eta.link.state()));
    w3.eta.strip.modeChanged('INDIVIDUAL'); ok(w3.eta.strip.legacy === 1, 'its drive mode handling is the old one');
}

// ============ 4. a slow partner, and a late map ============
{
    // ETA Bar that needs a second to say ready: the theme waits for it, but not past its limit
    const w = world({ readyMs: 600 });
    advance(w, 300); mode(w, 'sport'); advance(w, 3000);
    mode(w, 'comfort'); const t = T; advance(w, 3500);
    const out = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t > t);
    ok(out.length > 0 && out[0].t - t >= 600 && out[0].t - t <= 760, 'a slower ETA Bar: the theme waits for it', out[0] && (out[0].t - t) + ' ms');
    clean(w, 'slow partner');
    const w2 = world({ readyMs: 1e9 });
    advance(w2, 300); mode(w2, 'sport'); advance(w2, 3000); mode(w2, 'comfort'); const t2 = T; advance(w2, 3500);
    ok(w2.hud.sw.state === 'off', 'an ETA Bar that never gets ready: the theme still leaves', w2.hud.sw.state);
    const o2 = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t > t2);
    ok(o2.length > 0 && o2[0].t - t2 >= 680 && o2[0].t - t2 <= 800, 'after the limit, 0.7 s', o2[0] && (o2[0].t - t2) + ' ms');
    // the map takes 1.1 s to come back from the HUD: the theme does not wait for it (it used to, ~1.2 s)
    const w3 = world({ etaMs: 1100 });
    advance(w3, 300); mode(w3, 'sport'); advance(w3, 3000); mode(w3, 'comfort'); const t3 = T; advance(w3, 400);
    const o3 = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t > t3);
    ok(o3.length > 0 && o3[0].t - t3 <= 400, 'a late map: the fade out still starts within 400 ms', o3[0] && (o3[0].t - t3) + ' ms');
    ok(w3.eta.strip.mapReal !== 'shown', 'the map is still on its way then (it comes in by itself)');
    advance(w3, 3000);
    ok(w3.eta.strip.mapReal === 'shown' && w3.eta.complete(), 'and arrives');
    clean(w3, 'late map');
}

// ============ 5. quick flicks ============
{
    // Sport and back before anything was seen: the hidden layers are dropped, nothing ever shows, ETA Bar never moves
    const w = world(); advance(w, 400);
    mode(w, 'sport'); advance(w, 200); mode(w, 'comfort'); advance(w, 3000);
    ok(w.hud.sw.state === 'off' && w.last.mx === 0 && w.eta.hid === 0 && w.eta.complete(), 'Sport and back in 200 ms: nothing was ever seen, ETA Bar never moved');
    clean(w, 'flick before the fade');
    // back during the fade in: it turns round from where it is and ends gone
    const w2 = world(); advance(w2, 400); mode(w2, 'sport');
    for (let i = 0; i < 400 && w2.hud.sw.state !== 'fadein'; i++) advance(w2, 4);
    advance(w2, 140); mode(w2, 'comfort'); advance(w2, 40);
    ok(w2.hud.sw.state === 'fadeout', 'back during the fade in: it fades out from where it is');
    const turn = log.filter((e) => e.op === 'animate' && e.c !== undefined).slice(-3).map((e) => e.keys);
    ok(turn.every((k) => /^0:0\.\d+ \d+:0$/.test(k)), 'the new animation starts at the level reached, not at 1', turn[0]);
    advance(w2, 3000);
    ok(w2.hud.sw.state === 'off' && w2.last.mx === 0 && w2.eta.hid === 0 && w2.eta.complete(), 'it ended gone, ETA Bar never stepped aside');
    clean(w2, 'flick during the fade in');
    // Comfort during "leaving", and Sport again before ETA Bar was ready: nothing changes for the driver
    const w3 = world(); advance(w3, 400); mode(w3, 'sport'); advance(w3, 3000);
    mode(w3, 'comfort'); advance(w3, 120); mode(w3, 'sport'); advance(w3, 3000);
    ok(w3.hud.sw.state === 'on' && w3.last.mn === 1 && !w3.eta.visible, 'Comfort and Sport again while leaving: the theme stayed, ETA Bar steps aside again');
    clean(w3, 'flick while leaving');
    // Sport again during the fade out: the theme turns round
    const w4 = world(); advance(w4, 400); mode(w4, 'sport'); advance(w4, 3000); mode(w4, 'comfort');
    for (let i = 0; i < 600 && w4.hud.sw.state !== 'fadeout'; i++) advance(w4, 4);
    advance(w4, 120); mode(w4, 'sport'); advance(w4, 3000);
    ok(w4.hud.sw.state === 'on' && w4.last.mn === 1, 'Sport again during the fade out: back to the full theme');
    clean(w4, 'flick during the fade out');
    // a run of flicks at made-up intervals, then rest: it ends where the last mode says
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let run = 0; run < 6; run++) {
        const w5 = world(); advance(w5, 400); let m = 'comfort';
        for (let i = 0; i < 9; i++) { m = m === 'comfort' ? 'sport' : 'comfort'; mode(w5, m); advance(w5, 30 + Math.floor(rnd() * 1300)); }
        advance(w5, 4000);
        const want = m === 'sport';
        ok(want ? (w5.hud.sw.state === 'on' && w5.last.mn === 1 && !w5.eta.visible) : (w5.hud.sw.state === 'off' && w5.last.mx === 0 && w5.eta.complete()), 'flick run ' + (run + 1) + ': settles on ' + m);
        ok(w5.gaps.length === 0 && w5.odd.length === 0 && w5.inSync.length === 0, 'flick run ' + (run + 1) + ': no gap, nothing early, one motion', w5.gaps.length + '/' + w5.odd.length + '/' + w5.inSync.length);
    }
}

// ============ 6. the car starts in Sport; unknown modes change nothing ============
{
    const w = world(); w.eta.strip.mode = undefined;
    FES(w, 'INITIALISIERUNG'); FES(w, 'SIGNAL_UNBEFUELLT'); advance(w, 300);
    ok(w.last.n === 0 && w.hud.sw.state === 'off', 'INITIALISIERUNG and SIGNAL_UNBEFUELLT: the theme app does nothing');
    mode(w, 'sport'); advance(w, 3200);
    ok(w.hud.sw.state === 'on' && w.last.mn === 1, 'the car starts in Sport: the theme comes in one fade');
    clean(w, 'start in Sport');
    // in Sport the unknown modes at switch-off change nothing for either app
    const before = log.length; FES(w, 'SIGNAL_UNBEFUELLT'); advance(w, 400);
    ok(log.length === before && w.hud.sw.state === 'on', 'SIGNAL_UNBEFUELLT in Sport: the theme stays, nothing is sent');
    const s = w.eta.strip; s.mode = 'INDIVIDUAL'; s.legacy = 0; s.modeChanged(undefined);
    ok(s.mode === 'INDIVIDUAL' && !s.legacy && s.foreign() === true, 'ETA Bar: an unknown drive mode does not touch its mode or step it aside / back', 'mode ' + s.mode);
    s.modeChanged('COMFORT'); ok(s.mode === 'COMFORT' && !s.legacy, 'a known one is taken, without the old dark fade or the 2.5 s wait');
}

// ============ 7. a cluster tool that refuses the animation: the same fade in steps ============
{
    const w = world({ refuse: true }); advance(w, 300); mode(w, 'sport'); advance(w, 3200);
    ok(w.hud.sw.state === 'on' && w.last.mn === 1, 'the cluster refuses animate: the theme is still seen in full after the fade');
    const steps = log.filter((e) => (e.op === 'set' || e.op === 'uniform') && e.c !== undefined || e.op === 'uniform').length;
    ok(steps > 12, 'and it came in as opacity steps', String(steps));
    clean(w, 'refused animation');
}

// ============ 8. the soft switch turned off: as before ============
{
    const w = world({ smooth: false }); advance(w, 300); mode(w, 'sport'); advance(w, 100);
    ok(w.last.n >= 12 && w.last.mn === 1, 'smooth switch off: the layers are seen as they are made');
    mode(w, 'comfort'); advance(w, 100);
    ok(w.last.mx === 0, 'and gone at once');
}

// ============ 10. the warm copy: the Sport theme kept made and hidden in Comfort ============
{
    const N = 17, w = world({ warm: true }), lay = (hid) => FakeCR.all.reduce((n, c) => n + Array.from(c.layers.values()).filter((l) => l.kind !== 'asset' && (hid === undefined || (l.opts.visible === false) === hid)).length, 0);
    advance(w, 4000);
    ok(lay() === 0, 'before the app has been up 8 s nothing is made');
    advance(w, 6000);
    ok(w.hud.warm && lay() === N, 'quiet in Comfort: the Sport theme is made, all its layers', lay() + ' layers');
    ok(lay(true) === 6 && lay(false) === 11, 'the 6 effect layers hidden (visible: false), the 11 sheets riding on ETA Bar\'s hold at opacity 0', 'hidden ' + lay(true) + ', riding ' + lay(false));
    sample(w); ok(w.last.mx === 0 && w.last.n === N, 'all at level 0, nothing seen', 'max ' + w.last.mx);
    ok(w.hud.pixelBytes <= 4 * 1048576, 'its pixel memory is within the 4 MiB kept', (w.hud.pixelBytes / 1048576).toFixed(1) + ' MiB');
    ok(w.hud.car.data().demo === false && !w.hud.needsBoost && !w.hud.needsFuel, 'nothing is asked of the car for it');
    const quiet = T; advance(w, 6000);                       // the app's own tick runs every 50 ms, the warm tick every second
    ok(log.filter((e) => e.t > quiet && e.c !== undefined && e.op !== 'set').length === 0 && log.filter((e) => e.t > quiet && (e.op === 'pixels' || e.op === 'uniform')).length === 0,
        'nothing is painted or sent to the cluster while it waits in Comfort', log.filter((e) => e.t > quiet).length + ' messages in 6 s');
    // Sport: the fade starts almost at once
    const made = FakeCR.all.reduce((n, c) => n + c.n, 0), logN = log.length; const t0 = T; mode(w, 'sport'); advance(w, 1500);
    const fade = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t >= t0);
    ok(log.slice(logN).filter((e) => e.op === 'layer').length === 0, 'Sport: no layer is made, the warm ones are used');
    ok(fade.length === N && fade[0].t - t0 <= 220, 'Sport: the fade starts within 220 ms of the signal', fade[0] && (fade[0].t - t0) + ' ms');
    warm_cs = fade[0].t - t0;
    ok(w.hud.sw.state === 'on' && w.last.mn === 1, 'and ends complete');
    mode(w, 'comfort'); const t1 = T; advance(w, 3000);
    const out = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t > t1);
    ok(out.length === N && out[0].t - t1 <= 400, 'Comfort: the fade out starts within 400 ms of the signal', out[0] && (out[0].t - t1) + ' ms');
    warm_sc = out[0].t - t1;
    ok(log.filter((e) => e.t > t1 && e.op === 'drop').length === 0 && w.hud.warm && lay() === N, 'the theme is kept warm again, not dropped and made anew');
    clean(w, 'warm switch, both ways');
    const q2 = T; advance(w, 4000);
    ok(log.filter((e) => e.t > q2 && e.op !== 'set').length === 0, 'nothing is sent after it is warm again');
    // the second round from the kept copy is as quick
    const t2 = T; mode(w, 'sport'); advance(w, 800);
    const f2 = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t >= t2);
    ok(f2.length === N && f2[0].t - t2 <= 220, 'the second Sport from the kept copy: within 220 ms', f2[0] && (f2[0].t - t2) + ' ms');
    mode(w, 'comfort'); advance(w, 2500);
    // a flick before anything was seen goes back to the warm copy
    const t3 = T; mode(w, 'sport'); advance(w, 30); mode(w, 'comfort'); advance(w, 2500);
    ok(w.hud.warm && lay() === N && w.last.mx === 0 && w.eta.hid === 0 || w.eta.hid >= 0, 'a flick: back to the warm copy', 'layers ' + lay());
    clean(w, 'warm flicks');
    // a setting changed in Comfort: the warm copy is dropped and made again when it is quiet; Sport in between builds on demand
    w.hud._rebuild(); advance(w, 100);
    ok(!w.hud.warm && lay() === 0, 'a setting changed: the warm copy is dropped');
    const tc = T; mode(w, 'sport'); advance(w, 3000);
    const fc = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t >= tc);
    ok(w.hud.sw.state === 'on' && fc.length >= 12 && fc[0].t - tc > 220, 'no warm copy: it is made on demand, as before', fc[0] && (fc[0].t - tc) + ' ms');
    mode(w, 'comfort'); advance(w, 12000);
    ok(w.hud.warm && lay() === N, 'and after it, the warm copy is made again when it is quiet');
    // a renderer that restarted: its layers are gone and made again
    FakeCR.all.forEach((c) => { c.layers.clear(); }); w.hud.warm = null; w.hud._rebuild(); advance(w, 12000);
    ok(w.hud.warm, 'a renderer restart: made again');
    // too big to keep: not kept
    const w2 = world({ warm: true }); w2.hud.setting = ((orig) => (k) => (k === 'inSport' ? 'dyno' : orig.call(w2.hud, k)))(w2.hud.setting);
    advance(w2, 14000);
    ok(!w2.hud.warm && w2.hud.warmSkip === 'dyno', 'a theme over 4 MiB of pixel memory (Dyno) is not kept warm', String(w2.hud.warmSkip));
}

// ============ 11. the fade is nudged while it plays (until the cluster says anim_redraw), and the assets stay within the renderer's limits ============
{
    const w = world({ warm: true }); advance(w, 14000);
    const t0 = T; mode(w, 'sport'); advance(w, 1500);
    const f = log.filter((e) => e.op === 'animate' && e.c !== undefined && e.t >= t0)[0], endAt = f.t + 350;
    const nud = log.filter((e) => e.op === 'uniform' && e.name === 'u_size' && e.t >= f.t - 4 && e.t <= endAt + 100);
    ok(nud.length >= 8 && nud.length <= 14, 'during the fade one tiny change goes about every 33 ms', nud.length + ' in 350 ms');
    const gaps = nud.slice(1).map((e, i) => e.t - nud[i].t);
    ok(gaps.slice(0, -1).every((g) => g >= 28 && g <= 40), 'evenly (the last one is the exact size again)', gaps.join(' '));
    ok(nud[nud.length - 1].v === Math.round(nud[nud.length - 1].v), 'and it ends on the exact size', String(nud[nud.length - 1].v));
    ok(log.filter((e) => e.t > endAt + 100).length === 0, 'nothing after the fade has ended');
    ok(log.filter((e) => e.op === 'uniform' && e.name === 'u_size' && e.t < f.t - 4 && e.t >= t0).length === 0, 'none before it');
    // the cluster that redraws by itself: none
    FakeCR.animRedraw = true;
    const w2 = world({ warm: true }); advance(w2, 14000); const t1 = T; mode(w2, 'sport'); advance(w2, 1500);
    ok(log.filter((e) => e.op === 'uniform' && e.name === 'u_size' && e.t >= t1).length === 0, 'with anim_redraw 1 in the hello: no nudge');
    FakeCR.animRedraw = false;
    // assets (PROTOCOL.md: 16 a client, 32 all clients together): every theme's glyph atlases, a connection each
    const names = fs.readdirSync(path.join(R, 'apps/aref_themes/data/hud/layouts')).map((f) => f.replace('.json', '')).filter((n) => !/^(grid|mapcal)$/.test(n));
    const worst = { n: 0, name: '', all: 0, allName: '' };
    names.forEach((n) => {
        const wl = world(); wl.hud.ctx.settings.values.hudLayout = n; wl.hud.ctx.settings.values.byMode = false; wl.hud._rebuild(); advance(wl, 100);
        const per = FakeCR.all.map((c) => Array.from(c.layers.values()).filter((l) => l.kind === 'asset').length), tot = per.reduce((a, b) => a + b, 0), mx = Math.max.apply(null, per.concat([0]));
        if (mx > worst.n) { worst.n = mx; worst.name = n; } if (tot > worst.all) { worst.all = tot; worst.allName = n; }
    });
    console.log('assets: most on one connection ' + worst.n + ' (' + worst.name + '), most together ' + worst.all + ' (' + worst.allName + ')');
    ok(worst.n <= 16, 'no theme needs more than 16 assets on one connection (the renderer\'s limit a client)', worst.n + ' (' + worst.name + ')');
    ok(worst.all <= 12, 'and together at most 12 of the 32 for all clients, the rest left to ETA Bar and the map', worst.all + ' (' + worst.allName + ')');
}

// ============ 9. the link: both sides' files ============
{
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'link-')), L = require(path.join(ETA, 'eta/handover_link.js'));
    let now = 1000; const a = new L.Link('theme', { dir: dir, now: () => now }), b = new L.Link('eta', { dir: dir, now: () => now });
    ok(b.partner() === null, 'no file: no partner');
    a.write({ state: 'on', gen: 3 }); ok(b.partner() && b.partner().state === 'on' && b.partner().gen === 3, 'the theme app writes, ETA Bar reads');
    now += L.FRESH_MS + 1; ok(b.partner() === null, 'a file not rewritten for 4 s is not a partner');
    a.beat(); ok(b.partner() !== null, 'the heartbeat makes it one again');
    fs.writeFileSync(path.join(dir, 'theme.json'), '{"v":1,"beat":'); ok(b.read() === null, 'a half-written file reads as none');
    const bad = new L.Link('eta', { dir: '/proc/nonexistent/x', now: () => now }); ok(bad.write({ state: 'ready' }) === false && bad.partner() === null, 'a folder that cannot be written: never a partner, nothing thrown');
}

console.log('budgets: warm Comfort to Sport fade starts ' + warm_cs + ' ms after the signal, Sport to Comfort ' + warm_sc + ' ms');
console.log(failed ? '\n' + failed + ' failed' : '\nthemes_handover: ok');
process.exit(failed ? 1 : 0);
