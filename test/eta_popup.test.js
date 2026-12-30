'use strict';
/**
 * ETA Bar and BMW's pop-ups (Dec 30, heated steering): the strip leaves in one step on the car's heated-steering signal,
 * comes back as soon as the pop-up is gone (a short fade), a press again does not flicker it, and a signal with no pop-up
 * after it gives the strip back within EARLY_MS. A real Strip on a fake clock and a fake cluster client.
 * Run: node test/eta_popup.test.js
 */
const path = require('path'), Module = require('module'), fs = require('fs'), os = require('os'), assert = require('assert'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) {
    if (req === './px') req = path.join(R, 'apps/aref_carlyrics/art/px.js');
    else if (req.indexOf('./kit/') === 0) req = path.join(R, 'kit/runtime', req.slice(6) + '.js');
    return orig.call(this, req, parent, ...a);
};
// the clock: Date.now and the timers are ours, so a test runs seconds in no time
const clock = { t: 1e12, timers: [] };
Date.now = () => clock.t;
global.setTimeout = (fn, ms) => { const x = { at: clock.t + (ms || 0), fn: fn, unref() { return x; } }; clock.timers.push(x); return x; };
global.clearTimeout = (x) => { const i = clock.timers.indexOf(x); if (i >= 0) clock.timers.splice(i, 1); };
global.setInterval = () => ({ unref() { } });
const run = (ms) => {
    const end = clock.t + ms;
    for (;;) {
        const due = clock.timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        clock.timers.splice(clock.timers.indexOf(due), 1); clock.t = Math.max(clock.t, due.at); due.fn();
    }
    clock.t = end;
};
const { Strip } = require(path.join(R, 'apps/aref_eta/eta/strip.js'));

const tests = []; const test = (n, f) => tests.push([n, f]);
const slotsText = (rows) => rows.map((r) => 'slot 0x' + r[0] + ' status 2: ' + r[1]).join('\n');
const GUIDE = ['102', '0x1000313 class 0 map 1'], POP = ['200', '0x1000500 class 0 map 1'];

/** A strip with a preview showing, its client faked: every call it makes is kept with the time it was made. */
function rig() {
    clock.timers.length = 0; clock.t += 100000;
    const r = { calls: [], notes: [], statusAsked: 0 };
    const rec = (n) => function () { r.calls.push({ at: clock.t, n: n, a: [].slice.call(arguments) }); return 3; };
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'eta_popup_'));
    const ctx = { log: { info() { }, warn() { }, error() { } }, dataDir: dir, settings: { get: () => undefined } };
    const s = r.s = new Strip(ctx, (l) => r.notes.push({ at: clock.t, l: l }));
    s.cr = { set: rec('set'), animate: rec('animate'), stop: rec('stop'), pixels: rec('pixels'), status: () => { r.statusAsked++; } };
    s.ref = 1; s.blurRef = 2; s.ready = true;
    s.cfg.on = true; s.previewUntil = clock.t + 1e9; s.map = { state: 'shown', at: 0 };
    s.onSchedule = () => true;
    s.onYield = () => s.update(null, null);
    s.update(null, null);                       // the strip comes in (preview)
    run(5000);
    r.calls.length = 0; r.notes.length = 0;
    // what the client's status read sees: the cluster's slots
    r.status = (rows) => s._onStatus(slotsText(rows));
    r.shownNow = () => { let v = true; r.calls.forEach((c) => { if (c.n === 'set' && c.a[0] === 1 && c.a[1] && c.a[1].visible !== undefined) v = c.a[1].visible; }); return v; };
    r.lastVisible = () => { let v = null; r.calls.forEach((c) => { if (c.n === 'set' && c.a[0] === 1 && c.a[1] && c.a[1].visible !== undefined) v = { at: c.at, v: c.a[1].visible }; }); return v; };
    return r;
}

test('the strip is up before any pop-up', () => { const r = rig(); assert.strictEqual(r.s.shown, true); });
test('the heated-steering signal: out in one step, no animation, nothing waited for', () => {
    const r = rig(); const t0 = clock.t; r.s.earlyPopup();
    assert.strictEqual(r.s.shown, false);
    const v = r.lastVisible(); assert.ok(v && v.v === false && v.at === t0, 'hidden at once');
    assert.ok(!r.calls.some((c) => c.n === 'animate'), 'no spring out');
});
test('returns when the signal brings no pop-up: after EARLY_MS, by itself (not at a 1 s tick), a short fade', () => {
    const r = rig(); const t0 = clock.t; r.s.earlyPopup(); run(600); assert.strictEqual(r.s.shown, false);
    run(200); assert.strictEqual(r.s.shown, true); const v = r.lastVisible(); assert.strictEqual(v.v, true); assert.ok(v.at - t0 <= 760, 'back within ~0.72 s, was ' + (v.at - t0));
    run(400); const last = r.calls.filter((c) => c.n === 'set' && c.a[0] === 1 && c.a[1].opacity !== undefined);
    assert.ok(last.length >= 4 && last[last.length - 1].a[1].opacity === 1, 'faded in to full');
    assert.ok(!r.calls.some((c) => c.n === 'animate' && c.at >= t0 + 700 && /1\.0[1-9]|0\.3/.test(JSON.stringify(c.a))), 'no spring keys');
    assert.ok(r.notes.some((n) => /no BMW pop-up after the heated-steering signal/.test(n.l)));
});
test('the pop-up follows the signal: it stays out (guidance spot gone), and back the moment the spot is back', () => {
    const r = rig(); r.s.pendingRoute = true; r.s.guideWas = true;
    r.s.earlyPopup(); run(300);
    r.status([]);                                 // slot 0x102 gone: BMW's notice
    assert.ok(r.s.popKind === 'guide');
    for (let i = 0; i < 28; i++) { run(250); r.status([]); }                     // 7 s of the spot gone, read every 250 ms
    assert.strictEqual(r.s.shown, false, 'still out while the spot is gone');
    const t0 = clock.t; r.status([GUIDE]);        // the spot is back
    assert.strictEqual(r.s.shown, true, 'back in the same call'); assert.ok(clock.t === t0);
    assert.ok(r.notes.some((n) => /ms after the heated-steering signal/.test(n.l)));
});
test('a pop-up in the toggle slot keeps the 3 s hold, then returns by itself', () => {
    const r = rig(); r.status([POP]); assert.strictEqual(r.s.shown, false); run(1000); r.status([]); run(1500); assert.strictEqual(r.s.shown, false, 'the pop-up is on the cluster ~3 s');
    run(700); assert.strictEqual(r.s.shown, true, 'back as the hold ends, no 1 s tick');
});
test('pressed again (level 3, 2, 1): one hide, no flicker, one way back', () => {
    const r = rig(); r.s.pendingRoute = true; r.s.guideWas = true;
    r.s.earlyPopup(); run(250); r.s.earlyPopup(); r.status([]); run(250); r.s.earlyPopup(); run(250); r.s.earlyPopup(); run(400);
    assert.strictEqual(r.s.shown, false);
    const vis = r.calls.filter((c) => c.n === 'set' && c.a[0] === 1 && c.a[1].visible !== undefined).map((c) => c.a[1].visible);
    assert.deepStrictEqual(vis, [false], 'hidden once, not shown in between');
    r.status([GUIDE]); assert.strictEqual(r.s.shown, true);
    const vis2 = r.calls.filter((c) => c.n === 'set' && c.a[0] === 1 && c.a[1].visible !== undefined).map((c) => c.a[1].visible);
    assert.deepStrictEqual(vis2, [false, true]);
});
test('no strip on the cluster: the signal does nothing', () => {
    const r = rig(); r.s.cfg.on = false; r.s.update(null, null); run(1000); r.calls.length = 0; r.s.earlyPopup(); run(1000);
    assert.strictEqual(r.calls.length, 0);
});
test('a Check Control message keeps its own hide and the spring way back', () => {
    const r = rig(); r.s.hideFor(8000); r.s._changed(); assert.strictEqual(r.s.shown, false); r.calls.length = 0;
    run(8100); assert.strictEqual(r.s.shown, true); assert.ok(r.calls.some((c) => c.n === 'animate'), 'the spring in');
});
test('a guidance spot back does not cut a message hide', () => {
    const r = rig(); r.s.pendingRoute = true; r.s.guideWas = true; r.status([]); assert.strictEqual(r.s.shown, false);
    r.s.hideFor(8000); r.status([GUIDE]); assert.strictEqual(r.s.shown, false, 'the 8 s message hide stays'); run(8100); assert.strictEqual(r.s.shown, true);
});
test('the status is read every 250 ms only while a notice is up (guidance gone or a signal), not all the time', () => {
    const r = rig(); assert.ok((r.s.fastUntil || 0) <= clock.t);
    r.s.earlyPopup(); assert.ok(r.s.fastUntil > clock.t && r.s.fastUntil - clock.t <= 2000);
});

let failed = 0;
tests.forEach((t) => { try { t[1](); console.log('ok   ' + t[0]); } catch (e) { failed++; console.log('FAIL ' + t[0] + ': ' + (e && e.stack || e)); } });
if (failed) { console.log(failed + ' failed'); process.exit(1); } else console.log('all passed');
