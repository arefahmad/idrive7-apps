'use strict';
// Start Climate's start kinds (apps/aref_startclimate/startkind.js): node test/startclimate.test.js
// The timelines follow the car logs of Dec 9-11 (remote starts: nobody in the car, state 3, park heater on ~25 s in;
// starts from the seat: state 8 then 10 before the engine runs).
const assert = require('assert');
const path = require('path');
const SK = require(path.join(__dirname, '..', 'apps', 'aref_startclimate', 'startkind.js'));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const S = 1000, M = 60000;
const P = (running) => ({ running: running, stopped: true, inP: true });
// a sample every second from t0 to t1; at(t) may change the car's state first; returns the decisions
function run(k, t0, t1, sample, at) {
    const out = [];
    for (let t = t0; t <= t1; t += S) { if (at) at(t); const r = k.feed(sample(t), t); if (r) out.push([t, r.kind]); }
    return out;
}

test('a remote start: engine running with nobody in the car (state 3) -> remote, then ready when he gets in', () => {
    const k = new SK.StartKind();
    k.condition(3);
    const out = run(k, 0, 6 * M, (t) => P(t >= 1 * M), (t) => {
        if (t === 1 * M + 25 * S) k.parkHeater(true);
        if (t === 4 * M) k.condition(5);              // the door: someone is in the car
        if (t === 4 * M + 9 * S) k.condition(8);      // drive-ready
        if (t === 4 * M + 10 * S) k.condition(10);
    });
    assert.deepStrictEqual(out, [[1 * M, 'remote'], [4 * M + 9 * S, 'ready']]);
});

test('a start from the seat: state 8 then 10 before the engine -> manual, never ready', () => {
    const k = new SK.StartKind();
    k.condition(3);
    const out = run(k, 0, 3 * M, (t) => P(t >= 1 * M + 8 * S), (t) => {
        if (t === 1 * M) k.condition(5);
        if (t === 1 * M + 2 * S) k.condition(8);
        if (t === 1 * M + 4 * S) k.condition(10);
    });
    assert.deepStrictEqual(out, [[1 * M + 8 * S, 'manual']]);
});

test('state 3 after parking with the engine off is not a remote start', () => {
    const k = new SK.StartKind();
    k.condition(10);
    const out = run(k, 0, 5 * M, (t) => P(t < 10 * S), (t) => { if (t === 12 * S) k.condition(12); if (t === 15 * S) k.condition(3); });
    assert.deepStrictEqual(out, [[0, 'restart']]);    // only the app coming up mid-drive
});

test('the app comes up mid-drive (state 10, no remote start before) -> restart, no heat', () => {
    const k = new SK.StartKind();
    k.condition(10);
    assert.deepStrictEqual(run(k, 0, 10 * S, () => ({ running: true, stopped: false, inP: false })), [[0, 'restart']]);
});

test('the app restarted after a remote start and before he got in: ready once the car is drive-ready', () => {
    const k = new SK.StartKind({ remoteAt: 1000, readyAt: 0 });
    k.condition(5);
    const out = run(k, 3 * M, 5 * M, () => P(true), (t) => { if (t === 4 * M) k.condition(8); });
    assert.deepStrictEqual(out, [[4 * M, 'ready']]);
});

test('the app restarted after he was already in: no second heat', () => {
    const k = new SK.StartKind({ remoteAt: 1000, readyAt: 4 * M });
    k.condition(10);
    assert.deepStrictEqual(run(k, 8 * M, 9 * M, () => ({ running: true, stopped: false, inP: false })), [[8 * M, 'restart']]);
});

test('a remote start long ago does not make a later start from the seat ready', () => {
    const k = new SK.StartKind({ remoteAt: 1000, readyAt: 0 });
    k.condition(3);
    const out = run(k, 30 * M, 32 * M, (t) => P(t >= 31 * M), (t) => { if (t === 30 * M + 50 * S) k.condition(8); });
    assert.deepStrictEqual(out, [[31 * M, 'manual']]);
});

test('auto start-stop: the engine back within 90 s -> restart', () => {
    const k = new SK.StartKind();
    k.condition(10);
    const drive = (t) => ({ running: !(t >= 2 * M && t < 2 * M + 30 * S), stopped: true, inP: false });
    assert.deepStrictEqual(run(k, 1 * M, 3 * M, drive).map((x) => x[1]), ['restart', 'restart']);
});

test('no car state: the park heater coming on with the engine running -> remote; leaving P -> ready', () => {
    const k = new SK.StartKind();
    const out = run(k, 0, 6 * M, (t) => (t < 4 * M ? P(t >= 10 * S) : { running: true, stopped: true, inP: false }), (t) => { if (t === 35 * S) k.parkHeater(true); });
    assert.deepStrictEqual(out, [[35 * S, 'remote'], [4 * M, 'ready']]);
});

test('no car state and no park heater: unknown after a minute, nothing done', () => {
    const k = new SK.StartKind();
    assert.deepStrictEqual(run(k, 0, 3 * M, (t) => P(t >= 10 * S)), [[70 * S + 1 * S, 'unknown']]);
});

test('the car state decoded from either copy, and from the partial networks', () => {
    assert.strictEqual(SK.conditionFrom({ statusConditionVehicle: 'STANDFUNKTIONEN_KUNDE_NICHT_IM_FZG' }), 3);
    assert.strictEqual(SK.conditionFrom({ statusConditionVehicle: 10 }), 10);
    assert.strictEqual(SK.conditionFrom({ controlBasePartialNetworks: 'KOM_FAHREN' }), 10);
    assert.strictEqual(SK.conditionFrom({ controlBasePartialNetworks: 'KEINE_KOMMUNIKATION' }), 1);
    assert.strictEqual(SK.conditionFrom({ statusConditionVehicle: 'SIGNAL_UNGUELTIG' }), undefined);
    assert.strictEqual(SK.parkHeaterOn({ statusParkHeater: 'STANDHEIZUNG_EIN' }), true);
    assert.strictEqual(SK.parkHeaterOn({ statusParkHeater: 'STANDHEIZUNG_AUS' }), false);
    assert.strictEqual(SK.parkHeaterOn({ statusParkHeater: 'SIGNAL_UNGUELTIG' }), null);
});

let failed = 0;
for (const [name, fn] of tests) {
    try { fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.message || e)); }
}
console.log(tests.length - failed + '/' + tests.length + ' passed');
process.exit(failed ? 1 : 0);
