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
        if (r < worst) { worst = r; at = [Math.round(u * S.BG.w + 1240), Math.round(v * S.BG.h + 80)]; }
    }
    const name = zoom + (amt ? ' ' + amt : '');
    ok(worst > 0.9, name + ': the whole shape is filled', 'worst ' + (worst * 100).toFixed(0) + '% of the shape' + (worst <= 0.9 ? ' at ' + at : '') + ', cover ' + Math.round(g.sv * S.BG.h) + ' px (' + (1 / g.sv).toFixed(2) + 'x out)');
});
// 'whole': the cover's square lies inside the face (its corners and edges)
{
    const g = S.geoFor('bmw', { zoom: 'blur', zoomAmt: 'whole' }), src = require('fs').readFileSync(path.join(R, 'apps/aref_eta/eta/slot.js'), 'utf8');
    const P = S.faceOutline();
    const inside = (u, v) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const a = P[j], b = P[i]; if ((b[1] > v) !== (a[1] > v) && u < (a[0] - b[0]) * (v - b[1]) / (a[1] - b[1]) + b[0]) c = !c; } return c; };
    let out = 0; for (let t = 0; t <= 1; t += 0.05) [[g.u0 + g.su * t, g.v0], [g.u0 + g.su * t, g.v0 + g.sv], [g.u0, g.v0 + g.sv * t], [g.u0 + g.su, g.v0 + g.sv * t]].forEach((p) => { if (!inside(p[0], p[1])) out++; });
    ok(out === 0, 'whole: the entire cover sits inside the face', Math.round(g.sv * S.BG.h) + ' px square, ' + out + ' edge points outside');
}
// the shape is BMW's own gauge face (Dec 30, Aref: edges visible, the left not straight): on the ring's thin line as measured on
// his bare-gauge photo, no dent anywhere, and two straight lines beside the map
{
    const P = S.faceOutline().map((q) => [1240.5 + q[0] * S.BG.w, 80 + q[1] * S.BG.h]);
    const near = (x, y) => Math.min.apply(null, P.map((q, i) => { const r = P[(i + 1) % P.length], ex = r[0] - q[0], ey = r[1] - q[1], t = Math.max(0, Math.min(1, ((x - q[0]) * ex + (y - q[1]) * ey) / (ex * ex + ey * ey || 1))); return Math.hypot(x - q[0] - ex * t, y - q[1] - ey * t); }));
    const ring = [[1425, 108], [1532, 128.6], [1606, 160.3], [1677, 216.5], [1738.4, 279.2], [1765.7, 342], [1748, 411], [1692, 509.4], [1648, 565.8], [1580, 601]].map((q) => near(q[0], q[1]));
    ok(Math.max.apply(null, ring) < 3, 'bmw shape: on the ring\'s own line', Math.max.apply(null, ring).toFixed(1) + ' px at most');
    let dent = 0; for (let i = 1; i < P.length - 1; i++) { const a = P[i - 1], b = P[i], c = P[i + 1]; if (b[0] > 1560 && (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]) < -0.5) dent++; }
    ok(dent === 0, 'bmw shape: no dent along the ring');
    const line = (x0, y0, x1, y1) => { let m = 0; for (let t = 0; t <= 1; t += 0.05) m = Math.max(m, near(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t)); return m; };
    ok(line(1430, 588, 1484, 447) < 1 && line(1402, 173, 1478, 275) < 1, 'bmw shape: both lines beside the map are straight');
    const A = S.backdropMask('bmw', { top: 0.12, bottom: 0.12, left: 0.015, right: 0.25, opacity: 1, edges: 'custom' }, S.FULL_GEO, 553, 550);
    let step = 0; for (let y = 1; y < 550; y++) for (let x = 328; x < 553; x++) { const o = y * 553 + x; step = Math.max(step, Math.abs(A[o] - A[o - 1]), Math.abs(A[o] - A[o - 553])); }
    ok(step <= 9, 'his fades: no visible step anywhere toward the ring', step + ' of 255 at most');
    const mean = S.NUMBERS.slice(3, 6).map((n) => { let t = 0, k = 0; for (let y = n[1]; y < n[3]; y++) for (let x = n[0]; x < n[2]; x++) { t += (A[(y - 80) * 553 + x - 1241] || 0); k++; } return Math.round(t / k); });
    ok(Math.max.apply(null, mean) <= 20, 'his fades: the 40, 20 and 0 stay readable', mean.join(' '));
}
// the 0 and the battery icon stay clear in every mode (sharp and fill)
modes.forEach(([zoom, amt]) => {
    const look = Object.assign({}, EDGE, { zoom: zoom, zoomAmt: amt || '1.3' }), g = S.geoFor('bmw', look);
    const sharp = S.backdropMask('bmw', look, g, S.BW, S.BH), fill = S.backdropMask('bmw', look, S.FULL_GEO, S.FW, S.FH);
    const over = (l, t, r, b) => { let z = 0; for (let X = l; X <= r; X += 2) for (let Y = t; Y <= b; Y += 2) { const u = (X - 1240.5) / S.BG.w, v = (Y - 80) / S.BG.h; z = Math.max(z, sample(sharp, g, S.BW, S.BH, u, v), g.fill ? sample(fill, S.FULL_GEO, S.FW, S.FH, u, v) : 0); } return z; };
    ok(over(1741, 324, 1777, 364) === 0 && over(1687, 524, 1719, 549) === 0, zoom + (amt ? ' ' + amt : '') + ': nothing over the 0 or the battery');
});
// the widget's pictures: a stand-in cluster that writes a layer only while it's up (as compositor.cpp does), a while after
// it was sent, and counts it. A picture shown is what was written last
const wait = (ms) => new Promise((ok2) => setTimeout(ok2, ms));
function cluster(o) {
    const L = {}; let n = 1, sl = null;
    const cr = { renderState: !!o.fx, fx: [], effect: (q) => { const id = n++; L[id] = { f: { a: 0, vis: !!q.visible } }; cr.fx.push(L[id].f); return id; }, bind() {}, uniform: (id, k, v) => { if (k === 'u_a') L[id].f.a = v[0]; }, jpegs: true, jpegBackdrops: true, L: L, sets: [], artWrites: 0, native: 0, own: 0, status() { if (o.counts !== false && sl) { const w = {}, nth = {}; Object.keys(L).forEach((id) => { const z = L[id].z; if (!z) return; nth[z] = nth[z] === undefined ? 0 : nth[z] + 1; if (z !== 20) { w[z] = L[id].writes; w[z + '#' + nth[z]] = L[id].writes; } }); if (o.fx) w.art = cr.artWrites; sl.writes(w); } },
        image: (q) => { const id = n++; L[id] = { z: q.z, writes: 0, op: 1, vis: !!q.visible, now: null }; return id; }, asset: (q) => { const id = n++; L[id] = { writes: 0, art: q.format === 'rgba8' }; return id; }, drop: (id) => delete L[id],
        put(id, what) { const l = L[id]; const go = () => { if (l.q !== what) return; if (!l.vis) { setTimeout(go, 10); return; } l.now = what; l.writes++; }; l.q = what; setTimeout(go, o.ms || 60); return true; },
        pixels: (id, rects, px) => (L[id] && L[id].art ? (setTimeout(() => cr.artWrites++, 80), true) : L[id] && (L[id].z === 25 || L[id].z === 26) ? (cr.own++, cr.put(id, 'px' + px[0])) : L[id] && L[id].z === 21 ? cr.put(id, 'px' + Math.round(px[(200 * S.BW + 260) * 4] / 0.6)) : true),
        jpeg: (id, file) => { cr.native++; return cr.put(id, file); },
        set: (id, q) => { const l = L[id]; if (!l) return; if (l.f) { if (q.visible !== undefined) l.f.vis = q.visible; return; } if (q.opacity !== undefined) l.op = q.opacity; if (q.visible !== undefined) l.vis = q.visible; if (l.z) cr.sets.push([l.z, q.opacity, q.visible]); } };
    sl = new S.Slot(cr, {}, o.note || (() => {}));
    sl.fonts = { bold: 'bold', med: 'medium' };
    sl.setShape('bmw'); sl.setLook(Object.assign({}, EDGE, { zoom: 'blur', zoomAmt: '1.15' })); sl.setMusic({ size: 170 }); sl.create(); S.waxCoat('bmw', sl.look);     // (made ahead, as wantLook does)
    // (Dec 30: a cover and a backdrop each in two layers: the one shown, else the last made)
    const group = { 25: [25, 26, 28], 21: [21] }, pick = (z) => { const g = group[z] || [z], k = Object.keys(L).map((i) => L[i]).filter((l) => g.indexOf(l.z) >= 0), up = k.filter((l) => l.vis && l.op > 0); return up[up.length - 1] || k[k.length - 1] || {}; };
    return { cr, sl, at: pick };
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
    {   // fast skips and slow writes: whatever is visible always belongs to the song on display (or the one turning in), and cover and backdrop match
        // (Dec 30: the last song stays up until the next one's cover is written, so "the song named" lags by a turn)
        const { cr, sl, at } = cluster({ ms: 150 }); let wrong = 0, split = 0, shown = 0, step = 0;
        const covers = () => Object.keys(cr.L).map((i) => cr.L[i]).filter((l) => (l.z === 25 || l.z === 26) && l.vis && l.op > 0.02 && l.now);
        const watch = setInterval(() => {
            const d = sl.disp && sl.disp.title, f = sl.flip && sl.flip.title, ok2 = (n) => n === 'px' + (Number((d || 'S0').slice(1)) * 10) || (f && n === 'px' + (Number(f.slice(1)) * 10));
            const k = covers(); if (k.length) shown++; k.forEach((l) => { if (!ok2(l.now)) wrong++; });
            const c = seen(at(25)), b = seen(at(21)); if (c && b && k.length === 1 && Math.abs(c.slice(2) - b.slice(2)) > 1) split++;
        }, 4);
        for (const [t, ms] of [[1, 700], [2, 120], [3, 60], [4, 200], [5, 90], [6, 900], [5, 1200]]) { sl.update(true, song('S' + t)); await wait(30); const a = art(t * 10); sl.update(true, song('S' + t, a)); await wait(ms); step++; }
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
    const look0 = (o) => Object.assign({ edges: 'bmw', zoom: 'full', wax: 0, opacity: 1 }, o);
    {   // Like BMW's (Dec 31, Aref): one shape in every state, on a line round BMW's own numbers, fading in from there; no numbers of ours
        const W0 = S.BG.w, H0 = S.BG.h, X0 = S.DEF.x + S.BG.dx - W0 / 2, Y0 = S.DEF.y + S.BG.dy - H0 / 2, at = (A, X, Y) => A[Math.round(Y - Y0) * W0 + Math.round(X - X0)] || 0;
        const M = (o) => S.backdropMask('bmw', look0(Object.assign({ top: 0.015, bottom: 0.015, left: 0.015, right: 0.015 }, o)), S.FULL_GEO, W0, H0), A = M({ nums: true }), B = M({ nums: 'off' }), K = M({ nums: 'key' }), DG = require(path.join(R, 'apps/aref_eta/eta/digits.js'));
        const worst = {}; DG.numbers().forEach((n) => { let m = 0; for (let y = 0; y < n.h; y++) for (let x = 0; x < n.w; x++) if (n.a[y * n.w + x] > 9) m = Math.max(m, at(A, n.x + x, n.y + y)); worst[n.x] = m; });
        ok(Math.max.apply(null, Object.keys(worst).map((k) => worst[k])) <= 2, 'like BMW: nothing of the cover on any number, whatever the fades', JSON.stringify(worst));
        ok([[1450, 135], [1555, 165], [1655, 225], [1720, 290], [1735, 400], [1660, 520]].every((q) => at(A, q[0], q[1]) > 200), 'like BMW: out to the ring between the numbers', [[1450, 135], [1555, 165], [1655, 225], [1720, 290], [1735, 400], [1660, 520]].map((q) => at(A, q[0], q[1])).join(' '));
        ok(at(B, 1500, 130) > 150 && at(B, 1610, 180) > 200 && at(B, 1700, 250) > 200 && at(B, 1252, 100) > 200, 'engine off: whole, no trace of the numbers, to the tip of the band');
        ok(at(B, 1550, 598) < 60, 'engine off: OFF at the bottom is clear', at(B, 1550, 598));
        ok(at(A, 1753, 383) > 40 && at(K, 1753, 383) <= at(A, 1753, 383) / 2, 'OFF under the 0 is let through only with the engine off');
        {   // moved or resized (Dec 31, bug check): the numbers stay where BMW draws them; his own edges let them through too; another gauge: soft, nothing cut
            const m = cluster({}).sl, over = (M1, b) => { let z = 0; DG.numbers().forEach((n) => { for (let y = 0; y < n.h; y++) for (let x = 0; x < n.w; x++) if (n.a[y * n.w + x] > 9) { const X = Math.floor((n.x + x + 0.5 - b.x) / b.w * W0), Y = Math.floor((n.y + y + 0.5 - b.y) / b.h * H0); if (X >= 0 && Y >= 0 && X < W0 && Y < H0 && M1[Y * W0 + X] > 12) z++; } }); return z; };
            [{ x: 8 }, { x: -20, y: 12 }, { scale: 0.9 }].forEach((f) => { m.fit = Object.assign({ x: 0, y: 0, scale: 1 }, f); m._bgPlace(); const z = over(M({ nums: true }), m.boxRect()); ok(z === 0, 'moved ' + JSON.stringify(f) + ': no number covered', z); });
            m.fit = { x: 0, y: 0, scale: 1 }; m._bgPlace();
            ok(over(M({ nums: true, edges: 'custom' }), m.boxRect()) === 0, 'his own edges: the numbers show too');
            const Z = M({ nums: false }); ok(at(Z, 1600, 175) > 20 && at(Z, 1600, 175) < 230, 'another gauge: soft at the ring, nothing cut', at(Z, 1600, 175));
        }
        const { sl, at: layer } = cluster({ fx: true }); sl.setLook(look0({ nums: true })); sl.update(true, song('One'));
        ok(sl.showCarCover('One', COV + 'a.jpg') === true, 'like BMW: the car\'s own file, drawn by the cluster tool'); await wait(700);
        ok(layer(21).op === 1, 'like BMW: the backdrop up with the cover');
        sl.update(false, song('One')); ok(!layer(22).vis && !layer(21).vis, 'like BMW: off the cluster, gone with it');
    }
    {   // the coat with the numbers is made in small steps, and the look changes only once it's there (Dec 30)
        const { cr, sl, at: layer } = cluster({}); const two = look0({ nums: true, wax: 0.61 }), was = sl.look; sl.waiting = true; let done = 0; sl.onLook = () => done++;
        let last = Date.now(), gap = 0; const tick = setInterval(() => { gap = Math.max(gap, Date.now() - last); last = Date.now(); }, 1);
        const t0 = Date.now(); sl.wantLook(two); sl.update(true, song('One', art(60)));
        ok(sl.look === was && !layer(25).now && cr.own === 0, 'a new look: nothing sent before its numbers are made');
        while (!done && Date.now() - t0 < 5000) { sl.wantLook(two); await wait(3); } clearInterval(tick);
        ok(done === 1 && sl.look.wax === 0.61, 'a new look: shown once made', (Date.now() - t0) + ' ms, the longest hold ' + gap + ' ms');
        ok(gap < 60, 'a new look: nothing held up meanwhile', gap + ' ms');
        sl.update(true, song('One', art(60))); await wait(500); ok(seen(layer(25)) === 'px60' && layer(22).vis, 'a new look: then the cover, with its numbers');
        const eng = look0({ nums: 'off', wax: 0.61 }); sl.wantLook(eng); sl.wantLook(two); await wait(400); ok(sl.look.nums === true && done === 1, 'changed back meanwhile: nothing happens');
    }
    {   // the full map opening and closing (the scroll wheel twice): the whole widget fades as one, nothing stays and then snaps off
        const { sl, at } = cluster({}); const a = art(90); sl.setLook(look0({ nums: true, wax: 1 })); sl.update(true, song('One', a)); await wait(700);
        const ops = [], look = () => [21, 22, 25].map((z) => (at(z).vis ? at(z).op : 0)); let apart = 0, jump = 0, was = look();
        const w = setInterval(() => { const n = look(); ops.push(n[2]); if (Math.max.apply(null, n) - Math.min.apply(null, n) > 0.02) apart++; jump = Math.max(jump, Math.abs(n[2] - was[2])); was = n; }, 4);
        ok(was.every((v) => v === 1), 'full map: the widget is up');
        sl.fade(true); sl.update(true, song('One', a)); await wait(290); ok(look().every((v) => v === 0), 'full map opening: cover, backdrop and numbers faded out by 0.29 s', look().join(' '));
        sl.update(false, song('One', a)); await wait(100); sl.fade(false); sl.update(true, song('One', a)); await wait(400);
        ok(look().every((v) => v === 1), 'full map closing: back up'); ok(apart === 0 && jump <= 0.3, 'full map: together all the way, no snap', 'largest step ' + jump.toFixed(2));
        // opened and closed again at once, and a skip while the map is open
        sl.fade(true); await wait(60); sl.fade(false); await wait(400); ok(look().every((v) => v === 1), 'full map: closed again at once, still whole');
        sl.fade(true); sl.update(true, song('Two', art(120))); await wait(500); ok(look().every((v) => v === 0), 'full map open: a skip brings nothing up over it');
        sl.fade(false); sl.update(true, song('Two', art(120))); await wait(600); ok(seen(at(25)) === 'px120', 'then closed: the new song, its own cover', String(seen(at(25)))); clearInterval(w);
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
