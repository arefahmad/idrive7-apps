'use strict';
// ETA Bar's full map (apps/aref_eta/eta/fullmap.js): the double press, the hand-over, turning back, giving way, and the Sport cross-fade
const assert = require('assert'), path = require('path'), Module = require('module'), R = path.join(__dirname, '..');
// (the app's own './kit/...' and './px' are staged next to it in the car; here they come from the kit and Car Lyrics)
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) {
    if (req === './px') req = path.join(R, 'apps/aref_carlyrics/art/px.js');
    else if (req.indexOf('./kit/') === 0) req = path.join(R, 'kit/runtime', req.slice(6) + '.js');
    return orig.call(this, req, parent, ...a);
};
const F = require(path.join(R, 'apps', 'aref_eta', 'eta', 'fullmap.js')), SLOT = require(path.join(R, 'apps', 'aref_eta', 'eta', 'slot.js')), PICS = require(path.join(R, 'apps', 'aref_eta', 'eta', 'fullpics.js'));
const tests = []; const test = (n, f) => tests.push([n, f]);
/** A cluster on a fake clock: what was asked of it, and the renderer's status as the tool writes it. */
function rig(o) {
    const r = Object.assign({ t: 1000, log: [], calls: [], timers: [], map: true, other: false, ready: true, win: true, live: 200, saved: [], fx: {} }, o);
    r.later = (fn, ms) => { const x = { at: r.t + ms, fn: fn }; r.timers.push(x); return x; };
    let ids = 7;
    const c = (n) => function () { r.calls.push([n].concat([].slice.call(arguments))); return ids++; };
    const c7 = (n) => function () { r.calls.push([n].concat([].slice.call(arguments))); return 7; };
    r.cr = { ready: true, hostLayers: true, hostWindow: r.win, set: c7('set'), effect: function(o) { r.calls.push(['effect', o]); r.fx[ids] = o; return ids++; }, uniform: c7('uniform'), animate: c('animate'), stop: c7('stop'), asset: c('asset'), bind: c7('bind'), pixels: c7('pixels'),
        host: (into, m) => { r.calls.push(['host', into, m]); if (!r.hostedAt) r.hostedAt = r.t; }, unhost: () => { r.calls.push(['unhost']); r.hostedAt = 0; },
        status: () => { const up = r.hostedAt && r.t - r.hostedAt >= r.live && !r.stopped; r.f.status('target x\nlayer 5 video of waze-on-cluster on panel, content z 0: ' + (up ? 'shown' : 'waiting - target acquiring') + '\n  ' + (up ? 4 : 0) + ' sent, 0 unchanged, 1 within threshold\n'); } };
    r.f = new F.FullMap({ cr: () => r.cr, mapShown: () => r.map, foreign: () => r.other, speed: () => r.kmh, popup: () => !!r.pop, save: (x) => r.saved.push(x), note: (l) => r.log.push(l), later: r.later, now: () => r.t });
    r.run = (ms) => { const end = r.t + ms; while (r.t < end) { r.t += 10; r.timers.filter((x) => x.at <= r.t).forEach((x) => { r.timers.splice(r.timers.indexOf(x), 1); x.fn(); }); if (r.t % 500 === 0) r.f.tick(); } };
    r.hosts = () => r.calls.filter((x) => x[0] === 'host').map((x) => x[2].window.opened);
    return r;
}
test('normal view: nothing is asked of the cluster', () => { const r = rig(); r.run(5000); assert.strictEqual(r.calls.length, 0); });
test('on: hosted closed, opened once its picture is there; off: closed first, then given back', () => {
    const r = rig(); assert.ok(r.f.toggle()); assert.deepStrictEqual(r.hosts(), [false]); r.run(150); assert.deepStrictEqual(r.hosts(), [false]);
    r.run(200); assert.deepStrictEqual(r.hosts(), [false, true]); assert.ok(!r.f.open(), 'the widget stays till the edge reaches it'); r.run(1200); assert.ok(r.f.open()); r.run(3000); assert.deepStrictEqual(r.hosts(), [false, true]);
    r.f.toggle(); r.run(60); assert.ok(r.f.open()); assert.ok(!r.calls.some((x) => x[0] === 'unhost')); r.run(400); assert.ok(!r.f.open(), 'back once the edge has passed it');
    r.run(500); assert.ok(r.calls.some((x) => x[0] === 'unhost')); assert.strictEqual(r.f.phase, 'off'); assert.deepStrictEqual(r.saved, [true, false]);
});
test('pressed again while it closes: it opens from there, never given back', () => { const r = rig(); r.f.toggle(); r.run(600); r.f.toggle(); r.run(250); r.f.toggle(); r.run(2000); assert.deepStrictEqual(r.hosts(), [false, true, false, true]); assert.ok(!r.calls.some((x) => x[0] === 'unhost')); });
test('no picture in 6 s: given up, tried again later, not over and over', () => { const r = rig({ live: 1e9 }); r.f.toggle(); r.run(6300); assert.strictEqual(r.f.phase, 'off'); const n = r.hosts().length; r.run(5000); assert.strictEqual(r.hosts().length, n); });
test('Sport: put away at once, back after it', () => { const r = rig(); r.f.toggle(); r.run(800); r.other = true; r.f.tick(); assert.strictEqual(r.f.phase, 'off'); assert.ok(r.f.want); r.run(2000); assert.strictEqual(r.f.phase, 'off'); r.other = false; r.run(1200); assert.strictEqual(r.f.phase, 'open'); });
test('the map stops (CarPlay gone): BMW\'s cluster back', () => { const r = rig(); r.f.toggle(); r.run(800); r.stopped = true; r.map = false; r.run(2200); assert.strictEqual(r.f.phase, 'off'); });
test('an older cluster tool: nothing happens', () => { const r = rig({ win: false }); assert.strictEqual(r.f.toggle(), false); r.run(2000); assert.strictEqual(r.calls.length, 0); });
test('BC twice', () => {
    let n = 0; const d = new F.DoublePress(() => { n++; }); let t = 1000; const tap = (hold, gap) => { d.feed(0x40, t); t += hold; d.feed(0, t); t += gap; };
    d.feed(0, 900); tap(100, 200); assert.strictEqual(n, 0); tap(100, 2000); assert.strictEqual(n, 1);
    tap(100, 1500); tap(100, 1500); assert.strictEqual(n, 1, 'two slow presses are BMW\'s');
    tap(1500, 100); tap(100, 2000); assert.strictEqual(n, 1, 'a long press is a reset');
    d.feed(0x01, t); d.feed(0x41, t + 50); d.feed(0x01, t + 120); d.feed(0x41, t + 300); d.feed(0x01, t + 380); assert.strictEqual(n, 2, 'with the turn signal on too');
    d.feed(0x04, t + 900); d.feed(0, t + 950); d.feed(0x04, t + 1000); d.feed(0, t + 1050); d.feed(255, t + 1100); assert.strictEqual(n, 2, 'the high beam is no press');
    tap(100, 150); tap(100, 150); tap(100, 150); assert.strictEqual(n, 3, 'three presses flip once');
});
test('a bouncing contact is one press', () => { let n = 0; const d = new F.DoublePress(() => { n++; }); d.feed(0, 900); [[0x40, 1000], [0, 1015], [0x40, 1030], [0, 1120], [0x40, 1130], [0, 1165]].forEach((x) => d.feed(x[0], x[1])); assert.strictEqual(n, 0); d.feed(0x40, 1400); d.feed(0, 1500); assert.strictEqual(n, 1); });
test('no picture: the tries grow rarer', () => { const r = rig({ live: 1e9 }); r.f.toggle(); r.run(120000); assert.ok(r.hosts().length <= 5, String(r.hosts().length)); });
test('the map stopped while its slot still reads shown: no loop', () => { const r = rig(); r.f.toggle(); r.run(800); r.stopped = true; r.run(60000); assert.ok(r.hosts().length <= 6, String(r.hosts().length)); });
test('a stalk already pressed at the start is no press', () => { let n = 0; const d = new F.DoublePress(() => { n++; }); d.feed(0x40, 0); d.feed(0, 50); d.feed(0x40, 100); d.feed(0, 150); assert.strictEqual(n, 0); });
test('the cross-fade: ends by itself, sooner when what is behind it is there', () => {
    const r = rig(); const c = new F.Curtain({ cr: () => r.cr, note() {}, later: r.later, now: () => r.t }); c.draw();
    const a = r.calls.filter((x) => x[0] === 'animate'); assert.strictEqual(a.length, 1); assert.ok(/:0$/.test(a[0][2].keys), a[0][2].keys);
    r.run(50); c.lift(); r.run(200); c.lift(); c.lift(); assert.strictEqual(r.calls.filter((x) => x[0] === 'animate').length, 2); r.run(600);
    assert.deepStrictEqual(r.calls[r.calls.length - 1], ['set', 7, { visible: false }]);
    const q = rig(); const e = new F.Curtain({ cr: () => q.cr, note() {}, later: q.later, now: () => q.t }); e.draw(); q.run(2000); assert.deepStrictEqual(q.calls[q.calls.length - 1], ['set', 7, { visible: false }]);
});
test('the cross-fade drawn again half way goes on from there, and waits no longer than asked', () => {
    const r = rig(); const c = new F.Curtain({ cr: () => r.cr, note() {}, later: r.later, now: () => r.t }); c.draw(() => false, 0); r.run(80); const l = c.level(); assert.ok(l > 0.3 && l < 0.8); c.draw(() => false, 450);
    const a = r.calls.filter((x) => x[0] === 'animate'); assert.ok(Math.abs(Number(/^0:([\d.]+)/.exec(a[1][2].keys)[1]) - l) < 0.01); assert.strictEqual(r.calls.filter((x) => x[0] === 'uniform').length, 1);
    r.run(520); assert.ok(c.lifted); r.run(500); assert.strictEqual(c.level(), 0); assert.strictEqual(c.up, 0);
    c.draw(() => true, 0); r.run(260); assert.ok(c.lifted, 'ready: lifted as soon as it is dark');
});
test('buttons: BC by the stalk or by the cluster\'s page flips once', () => {
    let t = 1000; const how = []; const b = new F.Buttons({ now: () => t, learned: () => null, save() {}, note() {}, flip: (h) => how.push(h) });
    b.onStalk({ operationColumnStalks: 0 }); b.onPage({ statusActivationInstrumentPackBC: 5 }); b.onPage({ statusActivationInstrumentPackBC: 2147483647 });
    const press = (n) => { b.onStalk({ operationColumnStalks: 0x40 }); t += 60; b.onPage({ statusActivationInstrumentPackBC: n }); t += 60; b.onStalk({ operationColumnStalks: 0 }); t += 150; };
    press(6); press(7); assert.strictEqual(how.length, 1, 'both ways see it, one flip');
    t += 3000; b.onPage({ statusActivationInstrumentPackBC: 8 }); t += 400; b.onPage({ statusActivationInstrumentPackBC: 9 }); assert.strictEqual(how.length, 2);
    t += 3000; b.onPage({ statusActivationInstrumentPackBC: 10 }); t += 1500; b.onPage({ statusActivationInstrumentPackBC: 11 }); assert.strictEqual(how.length, 2, 'two slow ones are BMW\'s');
});
test('buttons: he picks one by pressing it twice; from then on only that one, twice', () => {
    let t = 1000, saved = null; const how = [], b = new F.Buttons({ now: () => t, learned: () => saved, save: (x) => { saved = x; }, note() {}, flip: (h) => how.push(h) });
    const at = (sig, v, ms) => { b.onAny(sig, v); t += ms; }, fav = (v) => ({ button: v }), press = (sig, v, ms) => { at(sig, fav(v), 90); at(sig, fav(0), ms || 200); };
    at('fav', fav(0), 10); at('mode', fav(0), 10); press('fav', 3); press('fav', 3); assert.strictEqual(how.length, 0, 'nothing picked: nothing happens'); t += 5000;
    b.learn(); press('mode', 1); t += 3000; press('fav', 3, 4000); press('fav', 5); press('fav', 5);
    assert.deepStrictEqual(saved, { sig: 'fav.button', val: '5' }, 'pressed once, or two slow ones, picks nothing'); assert.strictEqual(how.length, 1, 'and it flips at once, to show it');
    assert.ok(!b.learning()); t += 5000; press('fav', 3); press('fav', 3); press('mode', 1); press('mode', 1); assert.strictEqual(how.length, 1, 'other buttons are BMW\'s');
    t += 5000; press('fav', 5); assert.strictEqual(how.length, 1, 'once is BMW\'s'); t += 3000; press('fav', 5); press('fav', 5); assert.strictEqual(how.length, 2);
    t += 5000; at('fav', fav(5), 3); at('fav', fav(0), 3); at('fav', fav(5), 3); at('fav', fav(0), 3); assert.strictEqual(how.length, 3, 'bunched up on a busy moment (Dec 30): still counts');
    b.learn(); t += F.LEARN_MS + 1; press('mode', 1); press('mode', 1); assert.strictEqual(saved.sig, 'fav.button', 'too late: the old one stays');
});
test('his numbered buttons, as his car sends them: touched, pressed, touched, let go; a finger sliding over the others picks nothing', () => {
    let t = 1000, saved = null; const how = [], b = new F.Buttons({ now: () => t, learned: () => saved, save: (x) => { saved = x; }, note() {}, flip: (h) => how.push(h) });
    const S = 'statusFunctionalBookmarkButtons', st = (n, w, ms) => { const o = {}; for (let i = 1; i <= 8; i++) o['statusPushButtonFBM' + i] = i === n ? w : 'KEINE_AKTION'; b.onAny(S, o); t += ms; };
    const press = (n) => { st(n, 'TASTER_BERUEHRT', 300); st(n, 'TASTER_GEDRUECKT', 200); st(n, 'TASTER_BERUEHRT', 400); };
    st(0, '', 10); b.learn(); [5, 4, 3, 2].forEach((n) => st(n, 'TASTER_BERUEHRT', 600)); assert.strictEqual(saved, null);
    press(1); press(1); assert.deepStrictEqual(saved, { sig: S + '.statusPushButtonFBM1', val: '"TASTER_GEDRUECKT"' }); assert.strictEqual(how.length, 1);
    t += 5000; press(2); press(2); press(1); t += 3000; assert.strictEqual(how.length, 1); press(1); press(1); assert.strictEqual(how.length, 2); st(0, '', 10);
});
test('the closed picture lies where BMW\'s slot shows the map, and both outlines are inside the picture', () => {
    assert.strictEqual(F.FROM.x, 416 + F.SRC.x); assert.strictEqual(F.FROM.y, 120 + F.SRC.y); assert.strictEqual(F.FROM.w, F.SRC.w);
    assert.ok(Math.abs(F.RECT.w / F.SRC.w - F.RECT.h / F.SRC.h) < 0.01);
    const inside = (P, R) => P.every((p) => p[0] >= R.x && p[0] <= R.x + R.w && p[1] >= R.y && p[1] <= R.y + R.h);
    assert.ok(inside(F.OPEN, F.RECT)); assert.ok(inside(F.CLOSED, F.FROM));
});

// ---- the full view, end to end (Dec 30) ----
const ptSeg = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy); };
const toRing = (p, ring) => { let m = 1e9; for (let i = 0; i < ring.length - 1; i++) m = Math.min(m, ptSeg(p, ring[i], ring[i + 1])); return m; };
const inPoly = (p, P) => { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) if ((P[i][1] > p[1]) !== (P[j][1] > p[1]) && p[0] < (P[j][0] - P[i][0]) * (p[1] - P[i][1]) / (P[j][1] - P[i][1]) + P[i][0]) c = !c; return c; };
const RING = SLOT.FACE_RING, MIRROR = RING.map((p) => [1920 - p[0], p[1]]), N = F.OPEN.length, SIDE = (N - 4) / 2;
test('the open outline lies on the ring everywhere (< 3 px) on both sides, flat across the top and the bottom', () => {
    for (let side = 0; side < 2; side++) {
        const ring = side ? MIRROR : RING, from = side ? SIDE + 4 : 0;
        for (let i = from; i < from + SIDE - 1; i++) for (let k = 0; k <= 20; k++) {
            const a = F.OPEN[i], b = F.OPEN[i + 1], p = [a[0] + (b[0] - a[0]) * k / 20, a[1] + (b[1] - a[1]) * k / 20];
            assert.ok(toRing(p, ring) < 3, 'side ' + side + ' point ' + i + ' at ' + k + '/20: ' + toRing(p, ring).toFixed(2));
        }
    }
    assert.ok(F.OPEN[0][1] === F.TOP && F.OPEN[N - 1][1] === F.TOP && Math.abs(F.TOP - RING[0][1]) < 1 && Math.abs(F.OPEN[0][0] - RING[0][0]) < 6, 'up the ring to where it starts (1300, 92.7), then flat across (the notch hides the middle)');
    assert.ok(F.OPEN[SIDE - 1][1] === F.BOTTOM && F.OPEN[SIDE + 3][1] === F.BOTTOM && F.OPEN[SIDE + 4][1] === F.BOTTOM && F.BOTTOM <= 598, 'flat across the bottom, above BMW\'s i icon');
    assert.ok(Math.abs(F.OPEN[0][0] + F.OPEN[N - 1][0] - 1920) < 0.2, 'the left side mirrors the right');
});
test('the two outlines have as many points, within the renderer\'s 3 to 32', () => { assert.strictEqual(F.CLOSED.length, F.OPEN.length); assert.ok(F.OPEN.length >= 3 && F.OPEN.length <= 32, String(F.OPEN.length)); const flat = F.OPEN.filter((p, i) => i > 0 && i < N - 1 && (p[1] === F.TOP)); assert.strictEqual(flat.length, 0, 'no point wasted on the flat top'); });
test('the map goes round BMW\'s speed limit sign, and leaves the status row and the warning lights alone', () => {
    const sign = [[520, 577], [582, 577], [520, 650], [582, 650], [551, 600]];
    sign.forEach((p) => assert.ok(!inPoly(p, F.OPEN), 'the sign at ' + p));
    F.OPEN.forEach((p) => assert.ok(p[1] <= F.BOTTOM, 'nothing below the row at 606'));
    [[640, 690], [900, 690], [1400, 690], [1870, 245], [100, 500], [1800, 600], [1262, 604], [1262, 596 + 10]].forEach((p) => assert.ok(!inPoly(p, F.OPEN), 'BMW\'s own at ' + p));
});
test('the picture covers both outlines: closed where BMW\'s slot has it, open the whole outline and its edge, the arrow in the middle', () => {
    const k = F.RECT.w / F.SRC.w;
    assert.ok(Math.abs(k - 1.5) < 0.01 && F.RECT.w <= 1632 && Math.abs(F.RECT.h / F.SRC.h - k) < 0.01);
    assert.ok(F.SRC.x >= 0 && F.SRC.y >= 0 && F.SRC.x + F.SRC.w <= 1088 && F.SRC.y + F.SRC.h <= 480, 'inside Maps on cluster\'s 1088 x 480');
    assert.ok(F.RECT.x >= 0 && F.RECT.y >= 0 && F.RECT.x + F.RECT.w <= 1920 && F.RECT.y + F.RECT.h <= 720, 'inside the panel');
    const xs = F.OPEN.map((p) => p[0]), ys = F.OPEN.map((p) => p[1]);
    assert.ok(Math.min.apply(null, xs) - F.SOFT >= F.RECT.x && Math.max.apply(null, xs) + F.SOFT <= F.RECT.x + F.RECT.w, 'the edge too, left and right');
    assert.ok(Math.min.apply(null, ys) - F.SOFT >= F.RECT.y && Math.max.apply(null, ys) + F.SOFT <= F.RECT.y + F.RECT.h, 'and above and below');
    F.CLOSED.forEach((p) => assert.ok(p[0] >= F.FROM.x && p[0] <= F.FROM.x + F.FROM.w && p[1] >= F.FROM.y && p[1] <= F.FROM.y + F.FROM.h, 'closed ' + p));
    [256, 340, 440].forEach((my) => { const y = F.RECT.y + (my - F.SRC.y) * k; assert.ok(y > F.TOP + 100 && y < F.BOTTOM - 30, 'the arrow at map y ' + my + ' lands at ' + y); });
    assert.ok(Math.abs(F.RECT.x + 538 * k - 960) < 40, 'and near the middle across');
    assert.ok(F.SOFT >= 6 && F.SOFT <= 9, 'a short soft edge (' + 2 * F.SOFT + ' px)');
});
test('the numbers: BMW\'s, on both rings, up the ring to the top', () => {
    const items = PICS.numberItems(F.TOP + 2), by = {}; items.forEach((it) => { (by[it.name] = by[it.name] || []).push(it); });
    ['80', '60', '40', '20', '0'].forEach((n) => assert.strictEqual(by[n].length, 2, n + ' on both sides'));
    ['200', '160', '120', '100', 'Power %', 'mph', 'OFF'].forEach((n) => assert.strictEqual(by[n].length, 1, n));
    const left = (n) => by[n].filter((it) => it.x < 960)[0], right = (n) => by[n].filter((it) => it.x > 960)[0];
    // places measured on his photo (cluster px; the pictures have a 7 px margin)
    [['200', 644, 68], ['160', 476, 80], ['120', 322, 115], ['80', 217, 201], ['60', 131, 315], ['40', 177, 433], ['20', 259, 534], ['0', 371, 560]].forEach((e) => assert.ok(Math.abs(left(e[0]).x + PICS.MARGIN - e[1]) < 1 && Math.abs(left(e[0]).y + PICS.MARGIN - e[2]) < 1, 'left ' + e[0]));
    [['100', 1182, 70], ['80', 1334, 74], ['60', 1466, 92], ['40', 1572, 142], ['20', 1664, 217], ['0', 1738, 315]].forEach((e) => assert.ok(Math.abs(right(e[0]).x + PICS.MARGIN - e[1]) < 1 && Math.abs(right(e[0]).y + PICS.MARGIN - e[2]) < 1, 'right ' + e[0]));
    items.forEach((it) => { assert.strictEqual(it.rgba.length, it.w * it.h * 4); assert.ok(inPoly([it.x + it.w / 2, it.y + it.h * 0.7], F.OPEN) || inPoly([it.x + it.w / 2, it.y + PICS.MARGIN + 6], F.OPEN) || it.name === 'OFF', it.name + ' lies in the map'); let n = 0, max = 0; for (let i = 3; i < it.rgba.length; i += 4) { if (it.rgba[i]) n++; max = Math.max(max, it.rgba[i]); } assert.ok(n > 40 && max > 200, it.name + ' has ink'); });
});
test('OFF: ours only with the engine off, and the map takes no part of BMW\'s away then', () => {
    const q = (g) => { const r = rig({ kmh: 0, gauge: g }); r.f.o.gauge = () => r.g; r.g = g; r.f.toggle(); r.run(1200); return r; };
    const vis = (r, ref) => { let v = null; r.calls.forEach((x) => { if (x[0] === 'set' && x[1] === ref && x[2] && x[2].visible !== undefined) v = x[2].visible; }); return v; };
    const off = (r) => Object.keys(r.fx).map(Number).filter((id) => r.fx[id].fs === PICS.NUM_FS && r.fx[id].w === PICS.numberItems(0).filter((it) => it.name === 'OFF')[0].w && r.fx[id].x === PICS.numberItems(0).filter((it) => it.name === 'OFF')[0].x)[0];
    const a = q(true), b = q('off'); assert.ok(off(a) && off(b)); assert.notStrictEqual(vis(a, off(a)), true, 'engine on: no OFF'); assert.strictEqual(vis(b, off(b)), true, 'engine off: OFF is drawn');
    b.g = true; b.run(400); assert.strictEqual(vis(b, off(b)), false, 'and goes when the engine starts');
});
const fade = (r) => r.calls.filter((x) => x[0] === 'animate' && x[2].name === 'u_o');
const lastU = (r, ref) => { const u = r.calls.filter((x) => x[0] === 'uniform' && x[1] === ref && x[2] === 'u_s'); return u.length ? u[u.length - 1][3] : null; };
const keysOf = (x) => x[2].keys.split(' ').map((k) => k.split(':').map(Number));
test('opening: one move of u_o for every number and the speed (the window\'s own curve, 60 keys a second), the reverse on closing; nothing per frame', () => {
    const r = rig({ kmh: 0, live: 600 }); r.f.toggle(); r.run(400);
    assert.strictEqual(fade(r).length, 0, 'nothing yet while it waits for its picture');
    r.run(600); const a = fade(r), n = Object.keys(r.fx).filter((id) => r.fx[id].fs === PICS.NUM_FS || r.fx[id].fs === PICS.SPEED_FS).length;
    assert.ok(n >= 18 && a.length === n, 'a move for each of the ' + n + ' layers: ' + a.length);
    const k = keysOf(a[0]); assert.deepStrictEqual(k[0], [0, 0]); assert.strictEqual(k[k.length - 1][0], F.OPEN_MS); assert.strictEqual(k[k.length - 1][1], 1); assert.ok(k.length >= 50 && k.length <= 256, 'keys ' + k.length);
    k.forEach((q, i) => { if (i) { assert.ok(q[0] > k[i - 1][0] && q[1] >= k[i - 1][1]); assert.ok(Math.abs(q[0] - k[i - 1][0]) < 20); } });
    assert.ok(k[10][1] < 0.3 && k[k.length - 12][1] > 0.97, 'a short ease in, a long settle');
    a.forEach((x) => assert.strictEqual(x[2].keys, a[0][2].keys, 'the same move for all'));
    const n0 = r.calls.length; r.run(800); const per = r.calls.slice(n0).filter((x) => x[0] !== 'host' && x[0] !== 'uniform'); assert.ok(per.every((x) => x[0] === 'set' || x[0] === 'animate' || x[0] === 'unhost'), 'nothing per frame: ' + per.map((x) => x[0]).join());
    const before = fade(r).length; r.f.toggle(); r.run(100); const b = fade(r).slice(before); assert.strictEqual(b.length, n);
    const c = keysOf(b[0]); assert.deepStrictEqual(c[0], [0, 1]); assert.strictEqual(c[c.length - 1][0], F.CLOSE_MS); assert.strictEqual(c[c.length - 1][1], 0);
    r.run(1000); assert.strictEqual(r.f.phase, 'off');
});
test('each number comes in as the map\'s edge reaches it: its own start from where it lies between the outlines, 150 ms, the speed last', () => {
    const r = rig({ kmh: 5, live: 100 }); r.f.toggle(); r.run(300);
    const ps = {}; r.calls.filter((x) => x[0] === 'uniform' && x[2] === 'u_p').forEach((x) => { ps[x[1]] = x[3]; });
    const lay = Object.keys(r.fx).map(Number).filter((id) => r.fx[id].fs === PICS.NUM_FS && ps[id]).map((id) => ({ id: id, o: r.fx[id], p: ps[id] }));
    assert.ok(lay.length >= 17);
    const u = (t) => F.EASE_OPEN(t / F.OPEN_MS), time = (o) => { let lo = 0, hi = F.OPEN_MS; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (u(m) < o) lo = m; else hi = m; } return lo; };
    const nums = lay.filter((l) => l.p[2] === 0);
    nums.forEach((l) => { assert.ok(l.p[0] < l.p[1] && l.p[1] <= 1); assert.ok(Math.abs(time(l.p[1]) - time(l.p[0]) - F.FADE_MS) < 3 || time(l.p[1]) >= F.OPEN_MS - 3, 'a fade of ' + F.FADE_MS + ' ms'); });
    // nearer the closed outline = earlier (the clamp to the end of the move aside)
    const o = (l) => F.reach(l.o.x + l.o.w / 2, l.o.y + l.o.h / 2), t0 = (l) => time(l.p[0]);
    nums.forEach((a) => nums.forEach((b) => { if (o(a) < o(b) - 0.02 && t0(b) < F.OPEN_MS - F.FADE_MS - 5) assert.ok(t0(a) <= t0(b) + 1, 'reach ' + o(a).toFixed(2) + ' before ' + o(b).toFixed(2)); }));
    assert.ok(Math.max.apply(null, nums.map(t0)) - Math.min.apply(null, nums.map(t0)) > 200, 'spread over the move, not all at the end');
    const sp = lay.filter((l) => l.p[2] > 0); assert.ok(sp.length >= 1);
    sp.forEach((l) => { assert.ok(Math.abs(l.p[2] * l.o.h - 8) < 0.01, 'rises 8 px'); assert.ok(time(l.p[0]) > 0); });
    const lastNum = Math.max.apply(null, nums.map(t0)); assert.ok(time(sp[0].p[0]) >= lastNum - 1, 'the speed comes in after the last number starts');
    nums.forEach((l) => assert.ok(F.reach(l.o.x + l.o.w / 2, l.o.y + l.o.h / 2) >= 0));
});
test('BMW\'s M440i badge stays whole: the closed outline and its edge keep clear of it', () => {
    const badge = [[828, 150], [1095, 150], [828, 190], [1095, 190], [960, 188]];
    badge.forEach((p) => { const d = F.outlineDist(F.CLOSED, p[0], p[1]); assert.ok(d < -F.SOFT, 'the badge at ' + p + ' is ' + d.toFixed(1) + ' px from the closed edge'); });
    assert.ok(F.outlineDist(F.CLOSED, 960, 215) > F.SOFT, 'and the map is there below it');
});
test('the widget fades as the edge reaches it, and is back as the edge has passed on the way out', () => {
    const r = rig({ live: 100 }); r.f.toggle(); for (let i = 0; i < 100 && r.f.phase !== 'open'; i++) r.run(10); const t0 = r.f.at; let away = null, back = null; const ow = F.reach(1531, 354); assert.ok(ow > 0.1 && ow < 0.9, 'it lies between the outlines: ' + ow);
    for (let i = 0; i < 100 && away === null; i++) { r.run(10); if (r.f.open()) away = r.t - t0; }
    const want = F.timeAt(ow, true) - 100; assert.ok(Math.abs(away - want - (r.t - t0 - (r.t - t0))) < 60, 'away at ' + away + ', the edge is on it at ' + want);
    r.run(1500); r.f.toggle(); const t1 = r.t; for (let i = 0; i < 100 && back === null; i++) { r.run(10); if (!r.f.open()) back = r.t - t1; }
    assert.ok(back > 100 && back < 600 && Math.abs(back - F.timeAt(ow, false)) < 40, 'back at ' + back + ' ms, the edge passes at ' + F.timeAt(ow, false));
    assert.ok(r.f.away() === -1);
});
test('ETA Bar\'s assets and layers together stay under the renderer\'s limits (16 assets, 64 layers a client) with 3 to spare', () => {
    const fs = require('fs'), dir = path.join(R, 'apps', 'aref_eta', 'eta'), sites = (f, re) => (fs.readFileSync(path.join(dir, f), 'utf8').match(re) || []).length;
    const L = /cr\.(image|effect|mesh)\(/g, A = /cr\.asset\(/g;
    // the places in the other files that make layers and assets, and what each makes at most at once (a new one fails this: count it here)
    const known = { 'design.js': [1, 0, 1, 0], 'hudcard.js': [2, 0, 2, 0], 'island.js': [2, 0, 4, 0], 'slot.js': [13, 4, 17, 5], 'strip.js': [3, 0, 3, 0] };
    let layers = 0, assets = 0;
    Object.keys(known).forEach((f) => { const k = known[f]; assert.strictEqual(sites(f, L), k[0], f + ': layer sites changed'); assert.strictEqual(sites(f, A), k[1], f + ': asset sites changed'); layers += k[2]; assets += k[3]; });
    assert.strictEqual(fs.readdirSync(dir).filter((f) => /\.js$/.test(f) && !known[f] && /cr\.(image|effect|asset)\(/.test(fs.readFileSync(path.join(dir, f), 'utf8'))).join(), 'fullmap.js', 'only these files make layers');
    const r = rig({ kmh: 5 }); r.f.toggle(); r.run(1200);
    const mine = r.calls.filter((x) => x[0] === 'effect').length + 1, myAssets = r.calls.filter((x) => x[0] === 'asset').length;     // (+ the cross-fade's)
    assert.ok(myAssets <= 2, 'at most 2 new assets: ' + myAssets);
    assert.ok(assets + myAssets <= 16 - 3, 'assets ' + (assets + myAssets)); assert.ok(layers + mine <= 64 - 3, 'layers ' + (layers + mine));
});
test('the speed: mph from the car\'s km/h, smooth, no flicker, none when the car says nothing', () => {
    const r = rig({ kmh: 0 }); r.f.toggle(); r.run(1200);
    const ref = Object.keys(r.fx).filter((k) => r.fx[k].fs === PICS.SPEED_FS).map(Number)[0]; assert.ok(ref, 'the speed readout is a layer');
    assert.deepStrictEqual(lastU(r, ref), [1, 0, 0, 0], 'standing: 0');
    r.kmh = 80.5; r.run(1500); assert.deepStrictEqual(lastU(r, ref), [2, 5, 0, 0], '80.5 km/h is 50 mph');
    r.kmh = 160; r.run(1500); assert.deepStrictEqual(lastU(r, ref), [2, 9, 9, 0], '160 km/h is 99 mph');
    const n = r.calls.filter((x) => x[0] === 'uniform' && x[1] === ref && x[2] === 'u_s').length;
    for (let i = 0; i < 40; i++) { r.kmh = i % 2 ? 80.4 : 80.9; r.run(150); }
    const m = r.calls.filter((x) => x[0] === 'uniform' && x[1] === ref && x[2] === 'u_s').length; assert.ok(m - n <= 8, 'a speed on the edge between two numbers does not flicker: ' + (m - n));
    r.kmh = null; r.run(400); assert.deepStrictEqual(lastU(r, ref), [0, 0, 0, 0]);
    assert.deepStrictEqual(PICS.speedUniform(7), [1, 7, 0, 0]); assert.deepStrictEqual(PICS.speedUniform(88), [2, 8, 8, 0]); assert.deepStrictEqual(PICS.speedUniform(123), [3, 1, 2, 3]);
});
test('a BMW pop-up: the map steps aside (closed again), the numbers go, and it spreads again once the pop-up is gone', () => {
    const r = rig({ kmh: 30 }); r.f.toggle(); r.run(1000); assert.deepStrictEqual(r.hosts(), [false, true]);
    r.pop = true; r.run(700); assert.deepStrictEqual(r.hosts(), [false, true, false]); assert.strictEqual(r.f.phase, 'aside'); assert.ok(r.f.open(), 'the widget stays away meanwhile');
    assert.strictEqual(r.calls.filter((x) => x[0] === 'host').pop()[2].window.ms, F.ASIDE_MS, 'quickly');
    r.run(3000); assert.strictEqual(r.hosts().length, 3, 'stays closed as long as the pop-up is up'); assert.ok(!r.calls.some((x) => x[0] === 'unhost'), 'never given back for it');
    r.pop = false; r.run(1200); assert.deepStrictEqual(r.hosts(), [false, true, false, true]); assert.strictEqual(r.f.phase, 'open');
    r.pop = true; r.run(700); r.f.toggle(); r.run(2000); assert.strictEqual(r.f.phase, 'off', 'asked off while aside: it closes and goes');
});
test('Sport: the numbers and the speed go with the map at once; the readout of a map that was never up is never shown', () => {
    const r = rig({ kmh: 30 }); r.f.toggle(); r.run(1000);
    const vis = () => { const v = {}; r.calls.forEach((x) => { if (x[0] === 'set' && x[2] && x[2].visible !== undefined) v[x[1]] = x[2].visible; }); return v; };
    r.other = true; r.f.tick(); assert.strictEqual(r.f.phase, 'off'); assert.ok(r.f.want, 'and back after');
    // every layer we made is hidden (the stand-in client answers 7 to every set: all the sets are of one ref, the last one hides)
    Object.keys(r.fx).forEach((id) => assert.strictEqual(vis()[id], false, 'layer ' + id + ' hidden'));
    const q = rig({ kmh: 30, live: 1e9 }); q.f.toggle(); q.run(1500); assert.ok(!fade(q).length, 'no numbers while the map is not up');
});
test('the renderer\'s real status text: the hosted map on the panel counts, its own slot does not', () => {
    const real = (on, st, n) => 'target panel x\nlayer 41 video of waze-on-cluster on ' + on + ', content z 0: ' + st + '\n  ' + n + ' sent, 0 unchanged, 0 within threshold, 0 superseded, 0 settled, 0 failed (0 refused), 12 KB, 1 whole, 0 partial, 0 rects, 0 packed, 0 back to exact, 0 budget holds\nlayer 5 image of aref_eta on panel, content z 20: shown\n';
    const t = (text) => { const r = rig(); r.f.toggle(); r.f.status(text); return !!r.f.seen; };
    assert.ok(t(real('panel', 'shown', 12))); assert.ok(!t(real('map', 'shown', 12)), 'its own target is not the panel'); assert.ok(!t(real('panel', 'waiting - target acquiring', 0))); assert.ok(!t(real('panel', 'shown', 0)));
    assert.ok(t(real('panel', 'shown', 3).replace('content z 0', 'content z 0, guide_hold 0')));
});
test('a tool that cannot do it says what it lacks', () => { const r = rig({ win: false }); r.f.toggle(); assert.ok(r.log.some((l) => /host's window/.test(l)), r.log.join('|')); });
let bad = 0; tests.forEach((t) => { try { t[1](); console.log('ok   ' + t[0]); } catch (e) { bad++; console.log('FAIL ' + t[0] + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join(' | ')); } });
console.log(tests.length - bad + '/' + tests.length + ' passed'); process.exit(bad ? 1 : 0);
