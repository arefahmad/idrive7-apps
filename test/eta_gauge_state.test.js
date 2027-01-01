'use strict';
// When BMW shows the gauge's numbers (Dec 30, his photos): car state 5 none, 7 (ignition on, engine off) all, 10 all. main.js's own lines, run here.
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../apps/aref_eta/main.js'), 'utf8');
const a = src.indexOf('let gaugeNow = false'), b = src.indexOf('const slotTick = guard(', a); assert.ok(a > 0 && b > a);
const make = new Function('car', 'strip', 'ctx', 'guard', 'note2', 'log', src.slice(a, b) + '\nreturn { gauge: gauge, on: numbersOn };');
let feed = null; const d = { rpm: 0, stage: undefined }, strip = { mode: 'COMFORT', foreign: () => false };
const g = make({ data: () => d }, strip, { signals: { watch: (i, n, f) => { feed = Object.assign(feed || {}, f); return Promise.resolve({}); } } }, (n, f) => f, () => {}, {});
const st = (n) => feed.VehicleCondition({ statusConditionVehicle: n });
assert.strictEqual(g.gauge(), 'off', 'no state yet: by the engine, as before');
st('WOHNEN'); assert.strictEqual(g.gauge(), 'off'); st('PRUEFEN_ANALYSE_DIAGNOSE'); assert.strictEqual(g.gauge(), true, 'ignition on, engine off: the numbers show'); st(5); assert.strictEqual(g.gauge(), 'off');
st('FAHREN'); d.rpm = 800; assert.strictEqual(g.gauge(), true); st('SIGNAL_UNBEFUELLT'); assert.strictEqual(g.gauge(), true, 'no value: the last one stays');
strip.mode = 'SPORT'; assert.strictEqual(g.gauge(), false); console.log('eta_gauge_state: ok');
