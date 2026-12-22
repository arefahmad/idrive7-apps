'use strict';
/**
 * ETA Bar's music backdrop zoom (Dec 17): every mode fills the whole shape (no empty spot), the 'whole' cover lies
 * wholly inside the face, the 0 and the battery icon stay clear, and fast skips leave the fill and the sharp layer on
 * the newest song, faded as one. Run: node test/eta_backdrop_zoom.test.js
 */
const path = require('path'), Module = require('module'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) { if (req === './px') req = path.join(R, 'apps/aref_carlyrics/art/px.js'); if (req === './kit/canvas') return orig.call(this, path.join(R, 'kit/runtime/canvas.js'), parent, ...a); return orig.call(this, req, parent, ...a); };
const S = require(path.join(R, 'apps/aref_eta/eta/slot.js'));
let failed = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };
const EDGE = { top: 0.45, bottom: 0.12, left: 0.015, right: 0.015 };        // his settings: top Long fade
const modes = [['full'], ['fit'], ['blur', '1.15'], ['blur', '1.3'], ['blur', '1.5'], ['blur', 'whole']];
const box = { x: 0, y: 0, w: S.BG.w, h: S.BG.h };
// alpha of a layer showing geo of the box, W x H, at box point (u, v)
const sample = (A, geo, W, H, u, v) => { const lx = (u - geo.u0) / geo.su, ly = (v - geo.v0) / geo.sv; if (lx < 0 || ly < 0 || lx >= 1 || ly >= 1) return 0; return A[Math.floor(ly * H) * W + Math.floor(lx * W)] / 240; };
modes.forEach(([zoom, amt]) => {
    const look = Object.assign({}, EDGE, { zoom: zoom, zoomAmt: amt || '1.3' }), g = S.geoFor('bmw', look);
    const shape = S.backdropMask('bmw', look, S.FULL_GEO, 300, 300), sharp = S.backdropMask('bmw', look, g, S.BW, S.BH);
    const fill = g.fill ? S.backdropMask('bmw', look, S.FULL_GEO, S.FW, S.FH) : null;
    let worst = 1, at = null;
    for (let y = 0; y < 300; y += 2) for (let x = 0; x < 300; x += 2) {
        const want = shape[y * 300 + x] / 240; if (want < 0.05) continue;
        const u = (x + 0.5) / 300, v = (y + 0.5) / 300, a = sample(sharp, g, S.BW, S.BH, u, v), f = fill ? sample(fill, S.FULL_GEO, S.FW, S.FH, u, v) : 0;
        const got = 1 - (1 - a) * (1 - f), r = got / want;
        if (r < worst) { worst = r; at = [Math.round(u * 525 + 1268), Math.round(v * 520 + 94)]; }
    }
    const name = zoom + (amt ? ' ' + amt : '');
    ok(worst > 0.9, name + ': the whole shape is filled', 'worst ' + (worst * 100).toFixed(0) + '% of the shape' + (worst <= 0.9 ? ' at ' + at : '') + ', cover ' + Math.round(g.sv * 520) + ' px (' + (520 / (g.sv * 520)).toFixed(2) + 'x out)');
});
// 'whole': the cover's square lies inside the face (its corners and edges)
{
    const g = S.geoFor('bmw', { zoom: 'blur', zoomAmt: 'whole' }), src = require('fs').readFileSync(path.join(R, 'apps/aref_eta/eta/slot.js'), 'utf8');
    const P = JSON.parse(src.match(/bmw: poly\((\[\[.*?\]\])\)/s)[1]);
    const inside = (u, v) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i]; if ((b[1] > v) !== (a[1] > v) && u < (a[0] - b[0]) * (v - b[1]) / (a[1] - b[1]) + b[0]) c = !c; } return c; };
    let out = 0; for (let t = 0; t <= 1; t += 0.05) [[g.u0 + g.su * t, g.v0], [g.u0 + g.su * t, g.v0 + g.sv], [g.u0, g.v0 + g.sv * t], [g.u0 + g.su, g.v0 + g.sv * t]].forEach((p) => { if (!inside(p[0], p[1])) out++; });
    ok(out === 0, 'whole: the entire cover sits inside the face', Math.round(g.sv * 520) + ' px square, ' + out + ' edge points outside');
}
// the 0 and the battery icon stay clear in every mode (sharp and fill)
modes.forEach(([zoom, amt]) => {
    const look = Object.assign({}, EDGE, { zoom: zoom, zoomAmt: amt || '1.3' }), g = S.geoFor('bmw', look);
    const sharp = S.backdropMask('bmw', look, g, S.BW, S.BH), fill = S.backdropMask('bmw', look, S.FULL_GEO, S.FW, S.FH);
    const over = (l, t, r, b) => { let z = 0; for (let X = l; X <= r; X += 2) for (let Y = t; Y <= b; Y += 2) { const u = (X - 1268.5) / 525, v = (Y - 94) / 520; z = Math.max(z, sample(sharp, g, S.BW, S.BH, u, v), g.fill ? sample(fill, S.FULL_GEO, S.FW, S.FH, u, v) : 0); } return z; };
    ok(over(1741, 324, 1777, 364) === 0 && over(1687, 524, 1719, 549) === 0, zoom + (amt ? ' ' + amt : '') + ': nothing over the 0 or the battery');
});
// the widget's pictures: a stand-in cluster that writes a layer only while it's up (as compositor.cpp does), a while after
// it was sent, and counts it. A picture shown is what was written last
const wait = (ms) => new Promise((ok2) => setTimeout(ok2, ms));
function cluster(o) {
    const L = {}; let n = 1, sl = null;
    const cr = { renderState: !!o.fx, fx: [], effect: (q) => { const id = n++; L[id] = { f: { a: 0, vis: !!q.visible } }; cr.fx.push(L[id].f); return id; }, bind() {}, uniform: (id, k, v) => { if (k === 'u_a') L[id].f.a = v[0]; }, jpegs: true, jpegBackdrops: true, L: L, sets: [], artWrites: 0, native: 0, own: 0, status() { if (o.counts !== false && sl) { const w = {}; Object.keys(L).forEach((id) => { if (L[id].z && (L[id].z !== 20)) w[L[id].z] = L[id].writes; }); if (o.fx) w.art = cr.artWrites; sl.writes(w); } },
        image: (q) => { const id = n++; L[id] = { z: q.z, writes: 0, op: 1, vis: !!q.visible, now: null }; return id; }, asset: (q) => { const id = n++; L[id] = { writes: 0, art: q.format === 'rgba8' }; return id; }, drop: (id) => delete L[id],
        put(id, what) { const l = L[id]; const go = () => { if (l.q !== what) return; if (!l.vis) { setTimeout(go, 10); return; } l.now = what; l.writes++; }; l.q = what; setTimeout(go, o.ms || 60); return true; },
        pixels: (id, rects, px) => (L[id] && L[id].art ? (setTimeout(() => cr.artWrites++, 80), true) : L[id] && L[id].z === 25 ? (cr.own++, cr.put(id, 'px' + px[0])) : L[id] && L[id].z === 21 ? cr.put(id, 'px' + Math.round(px[(200 * S.BW + 200) * 4] / 0.6)) : true),
        jpeg: (id, file) => { cr.native++; return cr.put(id, file); },
        set: (id, q) => { const l = L[id]; if (!l) return; if (l.f) { if (q.visible !== undefined) l.f.vis = q.visible; return; } if (q.opacity !== undefined) l.op = q.opacity; if (q.visible !== undefined) l.vis = q.visible; if (l.z) cr.sets.push([l.z, q.opacity, q.visible]); } };
    sl = new S.Slot(cr, {}, o.note || (() => {}));
    sl.fonts = { bold: 'bold', med: 'medium' };
    sl.setShape('bmw'); sl.setLook(Object.assign({}, EDGE, { zoom: 'blur', zoomAmt: '1.15' })); sl.setMusic({ size: 170 }); sl.create();
    return { cr, sl, at: (z) => { const k = Object.keys(L).map((i) => L[i]).filter((l) => l.z === z); return k[k.length - 1] || {}; } };
}
const art = (v) => { const px = Buffer.alloc(300 * 300 * 4, 255); for (let i = 0; i < px.length; i += 4) px[i] = v; return { px: px, n: 300 }; };
const song = (t, bg) => ({ music: { title: t, artist: 'A', cover: null, pos: null, dur: null, bg: bg || null } });
const seen = (l) => (l.vis && l.op > 0 ? l.now : null);
(async () => {
    // the shape's mask in WebAssembly is the JavaScript one
    const PX = require(path.join(R, 'apps/aref_carlyrics/art/px.js')); await PX.load();
    ['bmw', 'heart', 'diamond', 'square'].forEach((sh) => {
        const look = Object.assign({}, EDGE, { opacity: 0.9, zoom: 'blur', zoomAmt: '1.15' }), g = S.geoFor(sh, look), t0 = process.hrtime(), A = S.backdropMask(sh, look, g, S.BW, S.BH), d = process.hrtime(t0);
        for (let i = 0; i < 7; i++) S.backdropMask('square', look, g, 20 + i, 20);           // (out of the few kept)
        const B = Buffer.from(A), J = S.maskJs(sh, look, g, S.BW, S.BH); let m = 0; for (let i = 0; i < J.length; i++) m = Math.max(m, Math.abs(J[i] - B[i]));
        ok(m <= 2, 'shape ' + sh + ': WebAssembly and JavaScript agree', 'largest gap ' + m + ' of 255, ' + (d[0] * 1e3 + d[1] / 1e6).toFixed(0) + ' ms');
    });
    const COV = '/tmp/mediaramdisk_hu/covers/';
    {   // our own decode: up within a moment of being written, cover and backdrop as one
        const { sl, at } = cluster({}); const a = art(40);
        sl.update(true, song('One', null)); ok(!seen(at(25)), 'no cover yet: nothing over the tile');
        const t0 = Date.now(); sl.update(true, song('One', a));
        while (!seen(at(25)) && Date.now() - t0 < 3000) await wait(5);
        const ms = Date.now() - t0;
        ok(ms < 400, 'our own cover is up soon after it is sent (3 s till Dec 22)', ms + ' ms, the cluster writing after 60');
        ok(at(21).op === at(25).op && at(24).op === at(25).op && at(20).op === undefined || at(21).op === at(25).op, 'cover, frame and backdrop at the same opacity', [at(25).op, at(24).op, at(21).op].join(' '));
        await wait(300); ok(at(25).op === 1 && at(21).op === 1, 'then full');
    }
    {   // the car's file, then ours of the same song: no second change; a file outside the car's folder never goes to the cluster
        const { cr, sl, at } = cluster({}); sl.update(true, song('One'));
        ok(sl.showCarCover('One', '/tmp/aref_covers/x.car.jpg') === false && cr.native === 0, 'a shared copy is not handed to the cluster (it refuses those)');
        ok(sl.showCarCover('One', COV + 'a.jpg') === true, 'the car\'s own file is');
        sl.update(true, song('One', art(9))); await wait(500); sl.update(true, song('One', art(9)));
        ok(seen(at(25)) === COV + 'a.jpg' && cr.own === 0, 'ours of the same song changes nothing');
        // refused after all: ours takes over, never tried again for this song
        sl.refused(false); ok(!seen(at(25)), 'a refused file: nothing shown (not the last cover)');
        ok(sl.showCarCover('One', COV + 'a.jpg') === false, '... not tried again for this song');
        sl.update(true, song('One', art(9))); await wait(500);
        ok(seen(at(25)) === 'px9' && /^px[89]$/.test(seen(at(21))), '... ours instead', seen(at(25)) + ' ' + seen(at(21)));
        ok(sl.showCarCover('Two', COV + 'b.jpg') === true, '... the next song natively again');
    }
    {   // fast skips and slow writes: whatever is visible always belongs to the song named, and cover and backdrop match
        const { sl, at } = cluster({ ms: 150 }); let wrong = 0, split = 0, shown = 0, name = null, step = 0;
        const watch = setInterval(() => { const c = seen(at(25)), b = seen(at(21)); if (c || b) shown++; if (c && b && Math.abs(c.slice(2) - b.slice(2)) > 1) split++; if (c && c !== 'px' + (name * 10) && at(25).op > 0.71) wrong++; }, 4);
        for (const [t, ms] of [[1, 700], [2, 120], [3, 60], [4, 200], [5, 90], [6, 900], [5, 700]]) { name = t; sl.update(true, song('S' + t)); await wait(30); const a = art(t * 10); sl.update(true, song('S' + t, a)); await wait(ms); step++; }
        clearInterval(watch);
        ok(wrong === 0 && split === 0 && shown > 20, 'fast skips: never another song\'s cover, never two pictures at once', 'wrong ' + wrong + ', apart ' + split + ', looks ' + shown);
        ok(seen(at(25)) === 'px50', 'going back to a song shows its cover', seen(at(25)));
    }
    {   // off the cluster: no layer left up (it would hold the panel); back: the cover again, without sending it twice
        const { cr, sl, at } = cluster({}); const a = art(70); sl.update(true, song('One', a)); await wait(500);
        const own = cr.own; sl.update(false, song('One', a)); ok(!at(25).vis && !at(24).vis && !at(21).vis, 'off the cluster: every layer hidden');
        ok(sl.showCarCover('Two', COV + 'c.jpg') === false && !at(25).vis, '... and a new cover does not bring one up');
        sl.update(true, song('One', a)); await wait(350); ok(seen(at(25)) === 'px70' && cr.own === own, 'back: the same picture, not sent again');
        sl.update(false, song('Two', null)); sl.update(true, song('Two', art(80))); sl.update(false, song('Two', null)); await wait(50);
        ok(!at(25).vis, 'hidden mid-send: stays hidden');
    }
    {   // a cluster that never reports a count
        const { sl, at } = cluster({ counts: false }); const t0 = Date.now(); sl.update(true, song('One', art(30)));
        while (!seen(at(25)) && Date.now() - t0 < 4000) await wait(5);
        ok(Date.now() - t0 < 800, 'no write counts at all: shown after a short wait', (Date.now() - t0) + ' ms');
    }
    {   // Like BMW's edges: the numbers are never covered, the art reaches the ring, and it's still one fade
        const box = { x: 1268, y: 94, w: 525, h: 520 }, M = S.bmwMasks(box), at = (A, X, Y) => A[Math.floor((Y - box.y) / box.h * 416) * 416 + Math.floor((X - box.x) / box.w * 416)] || 0;
        let worst = 0; S.NUMBERS.forEach((n) => { for (let X = Math.max(n[0], box.x); X < Math.min(n[2], box.x + box.w); X += 2) for (let Y = Math.max(n[1], box.y); Y < Math.min(n[3], box.y + box.h); Y += 2) worst = Math.max(worst, at(M.over, X, Y)); });
        ok(worst === 0, 'BMW edges: nothing laid over a number', 'most ' + worst);
        ok(at(M.over, 1600, 330) > 230 && at(M.light, 1700, 330) > 200 && at(M.light, 1450, 560) > 150, 'BMW edges: the art is full inside, near the ring and in the bottom left corner', [at(M.over, 1600, 330), at(M.light, 1700, 330), at(M.light, 1450, 560)].join(' '));
        ok(at(M.light, 1290, 300) === 0 && at(M.light, 1780, 340) === 0, 'BMW edges: nothing over the map or past the ring');
        const { cr, sl, at: layer } = cluster({ fx: true }); sl.setLook({ edges: 'bmw', zoom: 'blur', zoomAmt: '1.15', wax: 1 }); sl.update(true, song('One'));
        ok(sl.showCarCover('One', COV + 'a.jpg') === false, 'BMW edges: our own decode (a file cannot go into a shader picture)');
        const t0 = Date.now(); sl.update(true, song('One', art(50))); while (!seen(layer(25)) && Date.now() - t0 < 3000) await wait(5);
        ok(Date.now() - t0 < 900, 'BMW edges: shown once the art is written', (Date.now() - t0) + ' ms'); await wait(400);
        ok(cr.fx.every((f) => f.a === 1 && f.vis) && layer(25).op === 1 && !layer(21).vis, 'BMW edges: art and cover full together, the old layers off');
        sl.update(false, song('One')); ok(cr.fx.every((f) => !f.vis), 'BMW edges: off the cluster, hidden');
    }
    {   // the fill stays hidden in the other modes, fades with the sharp one in this
        const { cr, sl } = cluster({}); sl.update(true, song('One', art(30))); cr.sets.length = 0; sl._bgSet({ opacity: 0.45 });
        const f = cr.sets.filter((c) => c[0] === 20)[0], b = cr.sets.filter((c) => c[0] === 21)[0]; ok(f && b && f[1] === b[1], 'the fill fades with the sharp cover');
        sl.setLook(Object.assign({}, EDGE, { zoom: 'full' })); cr.sets.length = 0; sl._bgSet({ opacity: 1, visible: true });
        ok(cr.sets.some((c) => c[0] === 20 && c[2] === false), 'the fill stays hidden in the other modes');
    }
    console.log(failed ? failed + ' failed' : 'all passed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e.stack); process.exit(1); });
