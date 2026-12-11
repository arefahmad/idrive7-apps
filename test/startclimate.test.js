'use strict';
// Start Climate's start kinds (apps/aref_startclimate/startkind.js): node test/startclimate.test.js
const assert = require('assert');
const path = require('path');
const SK = require(path.join(__dirname, '..', 'apps', 'aref_startclimate', 'startkind.js'));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const P = (running) => ({ running: running, stopped: true, inP: true });
const S = 1000, M = 60000;
// feed a sample every second from t0 to t1, return the decisions
function run(k, t0, t1, sample) { const out = []; for (let t = t0; t <= t1; t += S) { const r = k.feed(sample(t), t); if (r) out.push([t, r.kind]); } return out; }

test('a manual start: the driver door opened just before the engine starts -> manual, no heat', () => {
    const k = new SK.StartKind();
    k.door(false, 0);
    run(k, 0, 10 * S, () => P(false));
    k.door(true, 11 * S); k.door(false, 15 * S);
    assert.deepStrictEqual(run(k, 11 * S, 30 * S, (t) => P(t >= 25 * S)), [[25 * S, 'manual']]);
});

test('a remote start with the head unit up: engine starts in P, doors shut for minutes -> remote', () => {
    const k = new SK.StartKind();
    k.door(false, 0);
    assert.deepStrictEqual(run(k, 0, 5 * M, (t) => P(t >= 4 * M)), [[4 * M, 'remote']]);
});

test('the driver got out, then a remote start a while later -> remote', () => {
    const k2 = new SK.StartKind();
    k2.door(false, 0);
    run(k2, 0, 5 * S, () => P(false));
    k2.door(true, 6 * S); k2.door(false, 9 * S);           // out of the car
    assert.deepStrictEqual(run(k2, 6 * S, 10 * M, (t) => P(t >= 6 * M)), [[6 * M, 'remote']]);
});

test('auto start-stop: the engine back after a short stop, or out of P -> restart, never remote', () => {
    const k = new SK.StartKind();
    k.door(false, 0);
    run(k, 0, 5 * S, () => P(false));
    assert.deepStrictEqual(run(k, 6 * S, 3 * M, (t) => ({ running: t < 2 * M || t >= 2 * M + 30 * S, stopped: true, inP: false })).map((x) => x[1]), ['restart', 'restart']);
    const k2 = new SK.StartKind();
    k2.door(false, 0);
    run(k2, 0, 5 * M, () => P(true));                       // (decided: remote after 45 s, below)
    assert.deepStrictEqual(run(k2, 5 * M + S, 7 * M, (t) => P(t < 6 * M || t >= 6 * M + 20 * S)), [[6 * M + 20 * S, 'restart']]);
});

test('head unit up with the engine running: remote only after 45 s in P with the doors shut', () => {
    const k = new SK.StartKind();
    k.door(false, 0);
    assert.deepStrictEqual(run(k, 0, 2 * M, () => P(true)), [[45 * S, 'remote']]);
});

test('head unit up with the engine running, a door opens or he drives off -> manual', () => {
    const k = new SK.StartKind();
    k.door(true, 0);                                       // the door that woke the head unit
    assert.deepStrictEqual(run(k, 0, M, () => P(true)), [[S, 'manual']]);
    const k2 = new SK.StartKind();
    k2.door(false, 0);
    assert.deepStrictEqual(run(k2, 0, M, (t) => ({ running: true, stopped: t < 10 * S, inP: t < 8 * S })), [[8 * S, 'manual']]);
});

test('no door reports: unknown, not remote', () => {
    const k = new SK.StartKind();
    assert.deepStrictEqual(run(k, 0, 5 * M, (t) => P(t >= 4 * M)), [[4 * M, 'unknown']]);
});

test('front door status: switches as numbers or names, null without them', () => {
    assert.strictEqual(SK.frontDoorOpen({ statusDoorSwitchDRD: 'TUER_OFFEN', statusDoorSwitchPSD: 'TUER_GESCHLOSSEN' }), true);
    assert.strictEqual(SK.frontDoorOpen({ statusDoorSwitchDRD: 0, statusDoorSwitchPSD: 1 }), true);
    assert.strictEqual(SK.frontDoorOpen({ statusDoorSwitchDRD: 0, statusDoorSwitchPSD: 0, statusDoorSwitchDRDR: 1 }), false);
    assert.strictEqual(SK.frontDoorOpen({ other: 1 }), null);
    assert.strictEqual(SK.frontDoorOpen(null), null);
});

let failed = 0;
tests.forEach(([name, fn]) => {
    try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message || e)); }
});
if (failed) { console.log(failed + ' failed'); process.exit(1); }
console.log('all ' + tests.length + ' passed');
