'use strict';
// Car Hub's touchpad test (apps/aref_touchpad/touchpad.js), on a fake clock with a CarPlay that keeps every touch
const assert = require('assert'), path = require('path');
const T = require(path.join(__dirname, '..', 'apps', 'aref_touchpad', 'touchpad.js'));
let t = 0, timers = []; global.setTimeout = (f, ms) => { timers.push({ at: t + ms, f: f }); return 0; };
const settle = () => new Promise((r) => setImmediate(r));
const run = async (test, ms, each) => { const end = t + ms; while (t < end) { t += 25; timers.filter((x) => x.at <= t).forEach((x) => { timers.splice(timers.indexOf(x), 1); x.f(); }); if (each) each(t); test.tick(); await settle(); } };
const rig = (o) => { t = 0; timers = []; const r = Object.assign({ P: true, sent: [], notes: [] }, o); r.test = new T.Test({ now: () => t, parked: () => r.P, note: (l) => r.notes.push(l), send: (x, y, a) => { r.sent.push([a, x, y, t]); return r.fail ? Promise.reject(new Error('timeout')) : Promise.resolve({ EntError: 'OK' }); } }); return r; };
const pad = (x, y) => ({ touchCoordinatesX1FrontSide: x, touchCoordinatesY1FrontSide: y });
const downs = (r) => { let d = false; r.sent.forEach((s) => { d = s[0] === 'TOUCH'; }); return d; };
(async () => {
    let r = rig({ P: false }); assert.strictEqual(r.test.start(), false); await run(r.test, 30000); assert.strictEqual(r.sent.length, 0, 'not in P: nothing');
    r = rig(); assert.ok(r.test.start()); await run(r.test, T.WAIT_MS - 50); assert.strictEqual(r.sent.length, 0);
    await run(r.test, 2000); const up = r.sent.slice(); assert.ok(up.length > 8 && up[0][2] > up[up.length - 1][2] + 150, 'up'); assert.strictEqual(up[up.length - 1][0], 'UNTOUCH');
    await run(r.test, 5500); const dn = r.sent.slice(up.length); assert.ok(dn[0][2] < dn[dn.length - 1][2] - 150, 'down'); assert.ok(!downs(r));
    await run(r.test, 4000); assert.strictEqual(r.test.stage, 'live'); let n = r.sent.length;
    await run(r.test, 1000, () => r.test.frame(pad(250, 250))); assert.strictEqual(r.sent.length, n, 'a finger at rest is no touch');
    r.test.frame(pad(4095, 4095)); let y = 100; await run(r.test, 1000, () => { y += 8; r.test.frame(pad(250, y)); }); assert.ok(r.sent.length > n + 5 && downs(r)); r.test.frame(pad(4095, 4095)); await run(r.test, 100); assert.ok(!downs(r), 'lifted');
    y = 100; await run(r.test, 500, () => { y += 8; r.test.frame(pad(250, y)); }); await run(r.test, 700); assert.ok(!downs(r), 'the pad went quiet: lifted');
    y = 100; await run(r.test, 500, () => { y += 8; r.test.frame(pad(250, y)); }); r.P = false; await run(r.test, 200); assert.strictEqual(r.test.stage, 'done'); assert.ok(!downs(r), 'left P: lifted'); n = r.sent.length;
    await run(r.test, 3000, () => r.test.frame(pad(9, t % 400))); assert.strictEqual(r.sent.length, n, 'and nothing after');
    assert.ok(r.sent.every((s) => s[1] >= T.BOX.x0 && s[1] <= T.BOX.x1 && s[2] >= T.BOX.y0 && s[2] <= T.BOX.y1));
    r = rig({ fail: true }); r.test.start(); await run(r.test, T.END_AT + 500); assert.strictEqual(r.test.stage, 'done'); assert.ok(!downs(r)); assert.ok(r.notes.some((l) => /failed: timeout/.test(l)));
    assert.ok(r.test.start(), 'again'); r.test.stop('x'); assert.strictEqual(r.test.stage, 'done');
    console.log('ok   touchpad test: parked only, two swipes, the pad as a finger, every touch lifted'); process.exit(0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
