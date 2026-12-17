'use strict';
/**
 * ETA Bar's music backdrop zoom (Dec 17): every mode fills the whole shape (no empty spot), the 'whole' cover lies
 * wholly inside the face, the 0 and the battery icon stay clear, and fast skips leave the fill and the sharp layer on
 * the newest song, faded as one. Run: node test/eta_backdrop_zoom.test.js
 */
const path = require('path'), Module = require('module'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) { if (req === './kit/canvas') return orig.call(this, path.join(R, 'kit/runtime/canvas.js'), parent, ...a); return orig.call(this, req, parent, ...a); };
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
// fast skips: five songs 40 ms apart; both layers written with the newest file, faded as one
{
    const calls = []; let nextRef = 1;
    const cr = { jpegBackdrops: true, image: (o) => ({ id: nextRef++, z: o.z }), asset: () => ({ id: nextRef++ }), pixels: () => true,
        set: (ref, o) => calls.push(['set', ref.z, JSON.stringify(o)]), jpeg: (ref, file) => { calls.push(['jpeg', ref.z, file]); return true; } };
    const sl = new S.Slot(cr, {}, () => {}); sl.setShape('bmw'); sl.setLook(Object.assign({}, EDGE, { zoom: 'blur', zoomAmt: '1.3' })); sl.create();
    sl.bgShown = true;
    for (let i = 1; i <= 5; i++) sl._nativeBg('Song ' + i, '/tmp/cover_' + i + '.jpg');
    const last = (z) => calls.filter((c) => c[0] === 'jpeg' && c[1] === z).pop();
    ok(last(20) && last(21) && last(20)[2] === '/tmp/cover_5.jpg' && last(21)[2] === '/tmp/cover_5.jpg', 'fast skips: the fill and the sharp cover both end on the newest song', 'fill ' + (last(20) || [])[2] + ', sharp ' + (last(21) || [])[2]);
    // every fill write comes right before its sharp write (the soft one under, never a song's sharp over another's fill)
    const seq = calls.filter((c) => c[0] === 'jpeg').map((c) => c[1] + ':' + c[2].slice(-5, -4));
    ok(seq.join(' ') === [1, 2, 3, 4, 5].map((i) => '20:' + i + ' 21:' + i).join(' '), 'fast skips: each song\'s fill, then its sharp cover, in order', seq.join(' '));
    calls.length = 0; sl._bgSet({ opacity: 0.45 });
    const ops = calls.filter((c) => c[0] === 'set' && (c[1] === 20 || c[1] === 21));
    ok(ops.length === 2 && ops[0][2] === ops[1][2], 'the fill fades with the sharp cover (same steps)');
    sl.setLook(Object.assign({}, EDGE, { zoom: 'full' })); calls.length = 0; sl._bgSet({ opacity: 1, visible: true });
    ok(calls.some((c) => c[1] === 20 && /"visible":false/.test(c[2])), 'the fill stays hidden in the other modes');
}
console.log(failed ? failed + ' failed' : 'all passed');
process.exit(failed ? 1 : 0);
