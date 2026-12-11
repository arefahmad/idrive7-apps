'use strict';
// Plain-Node tests for Cabin Light's Music Flow (not installed on the car).
//   node test/ambient_music.test.js
const assert = require('assert');
const path = require('path');
const APP = path.join(__dirname, '..', 'apps', 'aref_ambient');
const { Music } = require(path.join(APP, 'music.js'));
const { Lights } = require(path.join(APP, 'lights.js'));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

// a 120 BPM song, 3 minutes, a bar every 4 beats, its 4 s loudness windows between 0.3 and 0.7 (as most songs' are)
function song() {
    const beats = [], bar = [], loud = [];
    for (let t = 500, i = 0; t < 180000; t += 500, i++) { beats.push(t); bar.push(i % 4 === 0 ? 1 : 0); }
    for (let t = 0, i = 0; t < 180000; t += 4000, i++) loud.push([t, t + 4000, +(0.5 + 0.2 * Math.sin(i / 3)).toFixed(2)]);
    return { bpm: 120, beats, bar, hit: beats.map(() => 0.7), loud };
}
function flow(map, moving) {
    const m = Object.create(Music.prototype);
    m.moving = () => moving; m.map = map;
    return m;
}
const ks = (m) => { const out = []; for (let t = 1000; t < 179000; t += 100) out.push(m.flowAt(t, 500).k); return out.sort((a, b) => a - b); };
const pct = (v, p) => v[Math.floor(p * (v.length - 1))];

test('Flow while driving swings widely on a song with a middling loudness range', () => {
    const v = ks(flow(song(), true));
    assert.ok(pct(v, 0.05) < 0.4, 'quiet stretches go low: ' + pct(v, 0.05).toFixed(2));
    assert.ok(pct(v, 0.95) > 0.85, 'loud stretches go high: ' + pct(v, 0.95).toFixed(2));
    assert.ok(v[0] >= 0.2, 'never under 20 % while driving: ' + v[0].toFixed(2));
});

test('Flow parked goes lower than driving', () => {
    const d = ks(flow(song(), true)), p = ks(flow(song(), false));
    assert.ok(p[0] < d[0]);
    assert.ok(p[0] >= 0.08);
});

test('Flow breathes on the bar: the bar\'s first beat brighter than its middle', () => {
    const m = flow(song(), true);
    // bar starts at 500 + 2000n; same loudness window (4000-8000)
    assert.ok(m.flowAt(4500, 500).k > m.flowAt(5500, 500).k * 1.15);
});

test('a song that barely changes is not stretched', () => {
    const s = song();
    s.loud = s.loud.map((w) => [w[0], w[1], 0.5 + (w[0] % 8000 ? 0.02 : 0)]);
    assert.strictEqual(Music.span(s.loud), null);
    assert.deepStrictEqual(Music.span(song().loud).map((x) => x > 0.25 && x < 0.75), [true, true]);
});

// the car's 11 lights (Dec 11 log): 3 on bus 0, 8 on bus 1, upper and lower
const LIGHTS = [[0, 1, 'lower'], [0, 2, 'upper'], [0, 3, 'lower'], [1, 1, 'upper'], [1, 2, 'upper'], [1, 3, 'upper'], [1, 4, 'lower'],
    [1, 5, 'lower'], [1, 6, 'lower'], [1, 7, 'upper'], [1, 8, 'lower']].map((a, i) => ({ bus: a[0], nad: a[1], part: a[2], name: 'light ' + i, x: 0, y: i / 11 }));

function run(scene, seconds) {
    let now = 1e6;
    const L = new Lights({ diag: {}, log: { info() {}, warn() {} }, known: LIGHTS, now: () => now });
    L.scene = scene; L.t0 = now; L.writeMs = 200;
    // Flow's steps as music.js _flow makes them: every 200 ms, the sides in turn, the brightness rising and falling
    const k = (t) => 0.5 + 0.4 * Math.sin(t / 1500);
    L.musicPlan = (from, to) => { const out = []; for (let t = Math.ceil(from / 200) * 200; t <= to; t += 200) out.push({ at: t, bus: (t / 200) % 2, k: k(t), hue: 0, key: 'f' + t, soft: true }); return out; };
    const writes = [];
    for (const end = now + seconds * 1000; now < end;) {
        const w = L._musicNext();
        if (!w) { now += 40; continue; }
        writes.push({ at: now, lights: w.lights, want: w.want });
        w.lights.forEach((l) => L._last.set(l, { rgb: w.want.rgb, bright: w.want.bright, at: now, hold: w.hold }));
        now += 200;
    }
    return { L, writes };
}
const COMFORT = { kind: 'solid', upper: { rgb: [255, 150, 0], bright: 100 }, lower: { rgb: [0, 50, 255], bright: 100 }, speed: 2 };
const SPORT = { kind: 'solid', upper: { rgb: [255, 0, 0], bright: 100 }, lower: { rgb: [255, 0, 0], bright: 100 }, speed: 2 };

test('two-colour look: every light keeps its own colour and is reached at least every 3 s', () => {
    const { L, writes } = run(COMFORT, 20);
    const lastAt = new Map(), gaps = [];
    writes.forEach((w) => {
        assert.strictEqual(w.lights.length, 1, 'one light a write (one write for a side would show one colour on all)');
        const l = w.lights[0];
        assert.deepStrictEqual(w.want.rgb, l.part === 'upper' ? COMFORT.upper.rgb : COMFORT.lower.rgb);
        if (lastAt.has(l)) gaps.push(w.at - lastAt.get(l));
        lastAt.set(l, w.at);
    });
    assert.strictEqual(lastAt.size, L.lights.length, 'every light written');
    const worst = Math.max.apply(null, gaps);
    assert.ok(worst <= 3000, 'longest wait for a light: ' + worst + ' ms');
    console.log('     longest wait for a light: ' + worst + ' ms');
});

test('one-colour look: a whole side in one write', () => {
    const { writes } = run(SPORT, 5);
    assert.ok(writes.length > 10);
    writes.forEach((w) => { const bus = w.lights[0].bus; assert.strictEqual(w.lights.length, LIGHTS.filter((l) => l.bus === bus).length); });
});

let failed = 0;
for (const [name, fn] of tests) {
    try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message || e)); }
}
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all ' + tests.length + ' passed');
