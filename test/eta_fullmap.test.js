'use strict';
// ETA Bar's full map (apps/aref_eta/eta/fullmap.js): the double press, the hand-over, turning back, giving way, and the Sport cross-fade
const assert = require('assert'), path = require('path');
const F = require(path.join(__dirname, '..', 'apps', 'aref_eta', 'eta', 'fullmap.js'));
const tests = []; const test = (n, f) => tests.push([n, f]);
/** A cluster on a fake clock: what was asked of it, and the renderer's status as the tool writes it. */
function rig(o) {
    const r = Object.assign({ t: 1000, log: [], calls: [], timers: [], map: true, other: false, ready: true, win: true, live: 200, saved: [] }, o);
    r.later = (fn, ms) => { const x = { at: r.t + ms, fn: fn }; r.timers.push(x); return x; };
    const c = (n) => function () { r.calls.push([n].concat([].slice.call(arguments))); return 7; };
    r.cr = { ready: true, hostLayers: true, hostWindow: r.win, set: c('set'), effect: c('effect'), uniform: c('uniform'), animate: c('animate'), stop: c('stop'),
        host: (into, m) => { r.calls.push(['host', into, m]); if (!r.hostedAt) r.hostedAt = r.t; }, unhost: () => { r.calls.push(['unhost']); r.hostedAt = 0; },
        status: () => { const up = r.hostedAt && r.t - r.hostedAt >= r.live && !r.stopped; r.f.status('target x\nlayer 5 video of waze-on-cluster on panel, content z 0: ' + (up ? 'shown' : 'waiting - target acquiring') + '\n  ' + (up ? 4 : 0) + ' sent, 0 unchanged, 1 within threshold\n'); } };
    r.f = new F.FullMap({ cr: () => r.cr, mapShown: () => r.map, foreign: () => r.other, save: (x) => r.saved.push(x), note: (l) => r.log.push(l), later: r.later, now: () => r.t });
    r.run = (ms) => { const end = r.t + ms; while (r.t < end) { r.t += 10; r.timers.filter((x) => x.at <= r.t).forEach((x) => { r.timers.splice(r.timers.indexOf(x), 1); x.fn(); }); if (r.t % 500 === 0) r.f.tick(); } };
    r.hosts = () => r.calls.filter((x) => x[0] === 'host').map((x) => x[2].window.opened);
    return r;
}
test('normal view: nothing is asked of the cluster', () => { const r = rig(); r.run(5000); assert.strictEqual(r.calls.length, 0); });
test('on: hosted closed, opened once its picture is there; off: closed first, then given back', () => {
    const r = rig(); assert.ok(r.f.toggle()); assert.deepStrictEqual(r.hosts(), [false]); r.run(150); assert.deepStrictEqual(r.hosts(), [false]);
    r.run(200); assert.deepStrictEqual(r.hosts(), [false, true]); assert.ok(r.f.open()); r.run(3000); assert.deepStrictEqual(r.hosts(), [false, true]);
    r.f.toggle(); r.run(200); assert.ok(r.f.open()); assert.ok(!r.calls.some((x) => x[0] === 'unhost')); r.run(150); assert.ok(!r.f.open());
    r.run(500); assert.ok(r.calls.some((x) => x[0] === 'unhost')); assert.strictEqual(r.f.phase, 'off'); assert.deepStrictEqual(r.saved, [true, false]);
});
test('pressed again while it closes: it opens from there, never given back', () => { const r = rig(); r.f.toggle(); r.run(600); r.f.toggle(); r.run(250); r.f.toggle(); r.run(2000); assert.deepStrictEqual(r.hosts(), [false, true, false, true]); assert.ok(!r.calls.some((x) => x[0] === 'unhost')); });
test('no picture in 3 s: given up, tried again later, not over and over', () => { const r = rig({ live: 1e9 }); r.f.toggle(); r.run(3300); assert.strictEqual(r.f.phase, 'off'); const n = r.hosts().length; r.run(5000); assert.strictEqual(r.hosts().length, n); });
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
    assert.deepStrictEqual(saved, { sig: 'fav', val: JSON.stringify(fav(5)) }, 'pressed once, or two slow ones, picks nothing'); assert.strictEqual(how.length, 1, 'and it flips at once, to show it');
    assert.ok(!b.learning()); t += 5000; press('fav', 3); press('fav', 3); press('mode', 1); press('mode', 1); assert.strictEqual(how.length, 1, 'other buttons are BMW\'s');
    t += 5000; press('fav', 5); assert.strictEqual(how.length, 1, 'once is BMW\'s'); t += 3000; press('fav', 5); press('fav', 5); assert.strictEqual(how.length, 2);
    t += 5000; at('fav', fav(5), 3); at('fav', fav(0), 3); at('fav', fav(5), 3); at('fav', fav(0), 3); assert.strictEqual(how.length, 3, 'bunched up on a busy moment (Dec 30): still counts');
    b.learn(); t += F.LEARN_MS + 1; press('mode', 1); press('mode', 1); assert.strictEqual(saved.sig, 'fav', 'too late: the old one stays');
});
test('the closed picture lies where BMW\'s slot shows the map, and both outlines are inside the picture', () => {
    assert.strictEqual(F.FROM.x, 416 + F.SRC.x); assert.strictEqual(F.FROM.y, 120 + F.SRC.y); assert.strictEqual(F.FROM.w, F.SRC.w);
    assert.ok(Math.abs(F.RECT.w / F.SRC.w - F.RECT.h / F.SRC.h) < 0.01);
    const inside = (P, R) => P.every((p) => p[0] >= R.x && p[0] <= R.x + R.w && p[1] >= R.y && p[1] <= R.y + R.h);
    assert.ok(inside(F.OPEN, F.RECT)); assert.ok(inside(F.CLOSED, F.FROM));
});
let bad = 0; tests.forEach((t) => { try { t[1](); console.log('ok   ' + t[0]); } catch (e) { bad++; console.log('FAIL ' + t[0] + '\n     ' + (e.stack || e).split('\n').slice(0, 3).join(' | ')); } });
console.log(tests.length - bad + '/' + tests.length + ' passed'); process.exit(bad ? 1 : 0);
