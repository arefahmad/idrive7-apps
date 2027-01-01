'use strict';
/**
 * The edge fades of ETA Bar's music widget stay through a skip (Jan 1, Aref: "the fade should always be there regardless"): both covers' backdrops are drawn
 * by one layer, their shares always 1 together. Against the cluster tool's own service when its test build is there (HOST_SERVICE, CLIENT): real covers
 * written into assets, nothing refused, and no picture is sampled while it is being written. Else the same with a stand-in.
 * Run: node -r ./tools/node8_shim.js test/eta_mix_fade.test.js
 */
const path = require('path'), fs = require('fs'), cp = require('child_process'), Module = require('module'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) { if (req === './px') req = path.join(R, 'apps/aref_carlyrics/art/px.js'); const k = /^\.\/kit\/(\w+)$/.exec(req); if (k) return orig.call(this, path.join(R, 'kit/runtime/' + k[1] + '.js'), parent, ...a); return orig.call(this, req, parent, ...a); };
const S = require(path.join(R, 'apps/aref_eta/eta/slot.js'));
let failed = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ROOT = '/opt/src/idrive-apps/native/cluster-render/', BIN = process.env.HOST_SERVICE || ROOT + 'build/host/host_service', CLIENT = process.env.CLIENT || ROOT + 'js/cluster_render_client.js';
const SHARED = '/tmp/mediaramdisk_hu/covers/';

function standIn(o) {
    let n = 1; const A = {}, cr = { jpegs: true, jpegBackdrops: true, jpegAssets: o.assets, jpegShared: true, kinds: {} };
    ['image', 'effect', 'asset'].forEach((k) => { cr[k] = (q) => { const id = n++; cr.kinds[id] = k; A[id] = { k: k, q: q, w: 0 }; return id; }; });
    const wr = (id) => { setTimeout(() => { if (A[id]) A[id].w++; }, 40); return true; };
    cr.jpeg = wr; cr.pixels = wr; cr.set = () => {}; cr.bind = () => {}; cr.uniform = () => {}; cr.drop = (id) => { delete A[id]; };
    cr.status = () => { const w = {}, nth = {}; let as = 0; Object.keys(A).forEach((id) => { const a = A[id]; if (a.k === 'image') { const z = a.q.z; nth[z] = nth[z] === undefined ? 0 : nth[z] + 1; w[z] = w[z + '#' + nth[z]] = a.w; } if (a.k === 'asset' && a.q.w === 352 && a.q.format === 'rgba8') w['as#' + as++] = a.w; }); cr.slot.writes(w); };
    return cr;
}

/** Skips through songs; what the mix's shares were at every step, and which picture each side sampled. */
async function drive(cr, label, songs) {
    const sl = new S.Slot(cr, {}, () => {}), T = { shares: [], bad: 0, hot: {}, lit: 0 };
    cr.slot = sl; sl.turns = false; sl.fonts = { bold: 'bold', med: 'medium' };
    const u = cr.uniform.bind(cr), j = cr.jpeg.bind(cr), b = cr.bind.bind(cr), bound = {};
    cr.bind = (ref, name, a) => { if (ref === sl.mix || name === 'u_0' || name === 'u_1') bound[name] = a; return b(ref, name, a); };
    cr.jpeg = (ref, f, q) => { if (sl.mixed && (bound.u_0 === ref || bound.u_1 === ref) && (sl.mixW[0] > 0 || sl.mixW[1] > 0)) T.bad++; return j(ref, f, q); };
    cr.uniform = (ref, name, v) => { if (ref === sl.mix && name === 'u_w') T.shares.push(v[0] + v[1]); return u(ref, name, v); };
    sl.setShape('bmw'); sl.setLook({ zoom: 'full', edges: 'bmw', top: 0.05, bottom: 0.25, left: 0.05, right: 0.05 }); sl.setMusic({ size: 170 }); sl.create();
    const c = (t) => ({ music: { title: 'S' + t, artist: 'A', cover: null, pos: null, dur: null, bg: null, dir: 1 } });
    for (let t = 0; t < songs.length; t++) {
        sl.update(true, c(t)); await wait(30); if (!sl.showCarCover('S' + t, songs[t])) T.bad += 100;
        for (let i = 0; i < 60; i++) { sl.update(true, c(t)); await wait(20); }
        if (t === 0) { ok(sl.up && sl.disp && sl.disp.title === 'S0', label + ': the first cover comes up', JSON.stringify(sl.disp)); T.shares = []; }
    }
    return { T, sl };
}

(async () => {
    {
        const { T, sl } = await drive(standIn({ assets: true }), 'stand-in', ['a', 'b', 'c', 'd'].map((x) => SHARED + x + '.jpg'));
        ok(sl.mixed && T.shares.length > 20 && T.shares.every((x) => Math.abs(x - 1) < 1e-9), 'stand-in: the edge keeps its fade through 3 skips', T.shares.length + ' steps, ' + Math.min(...T.shares) + ' to ' + Math.max(...T.shares));
        ok(T.bad === 0, 'stand-in: no picture on display is written over', String(T.bad));
        ok(sl.disp.title === 'S3', 'stand-in: the last song is the one shown', sl.disp.title);
        ok(sl.trim() || sl.disp.face === 1, 'stand-in: the spare cover can still be let go');
        sl.setLook({ zoom: 'blur', zoomAmt: '1.15' }); sl.update(true, { music: { title: 'S9', artist: 'A' } }); sl.showCarCover('S9', SHARED + 'a.jpg');
        ok(!sl.mixed, 'stand-in: the blurred fill keeps its own layers');
        const old = await drive(standIn({ assets: false }), 'older tool', [SHARED + 'a.jpg', SHARED + 'b.jpg']);
        ok(!old.sl.mixed && old.sl.disp.title === 'S1', 'older tool: as before');
    }
    if (fs.existsSync(BIN) && fs.existsSync(CLIENT) && process.env.REAL) {
        const scenes = fs.mkdtempSync('/tmp/mixscenes-'), sock = '/tmp/mix-' + process.pid + '.sock';
        fs.mkdirSync(SHARED, { recursive: true });
        const files = ['cover.jpg', 'cover_demo.jpg'].map((f, i) => { fs.copyFileSync(path.join(__dirname, 'fixtures', f), SHARED + 'mix' + i + '.jpg'); return SHARED + 'mix' + i + '.jpg'; });
        const svc = cp.spawn(BIN, [sock, scenes], { stdio: ['pipe', 'pipe', 'ignore'] }); await wait(800);
        const M = require(CLIENT), CR = M.ClusterRender || M, cr = new CR('aref_eta', sock), refused = [];
        const proto = require(path.join(R, 'apps/aref_eta/eta/strip.js')).Strip.prototype;
        cr.on('refused', (op, ref, why) => refused.push(op + ': ' + why));
        const st = Object.create(proto); Object.assign(st, { cfg: {}, popSince: {}, state: {}, note() {}, _foreignFrom() {} });
        let last = null; cr.on('status', (x) => { last = x; st.slot = cr.slot; try { st._onStatus(String(x)); } catch (e) { /* the strip's own parts */ } });
        await new Promise((r) => { cr.on('ready', r); cr.connect(); });
        ok(cr.jpegAssets, 'service: takes covers into assets');
        const { T, sl } = await drive(cr, 'service', [files[0], files[1], files[0], files[1]]);
        ok(!refused.length, 'service: nothing refused', refused.join(' | '));
        ok(sl.mixed && T.shares.length > 20 && T.shares.every((x) => Math.abs(x - 1) < 1e-9), 'service: the edge keeps its fade through 3 skips', T.shares.length + ' steps');
        ok(T.bad === 0 && sl.disp.title === 'S3' && sl.layerWritesSeen !== 0, 'service: no picture on display written over, the last song shown', sl.disp.title);
        ok(/effect of aref_eta on panel, content z 21[^\n]*: shown/.test(last), 'service: the one layer is drawn', (last.match(/^layer[^\n]*effect[^\n]*z 21[^\n]*/m) || [''])[0]);
        console.log((last.match(/^asset[^\n]*352x352[^\n]*/mg) || []).join('\n'));
        cr.close(); svc.kill();
    }
    console.log(failed ? failed + ' FAILED' : 'all ok'); process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
