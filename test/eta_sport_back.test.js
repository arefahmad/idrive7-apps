'use strict';
/**
 * Sport's cluster coming and going (Dec 30, Aref: back to Comfort got laggy). Into Sport: the dark fade. Back: none, and one still
 * up from a quick flip clears at once. The ETA comes with the map, not on the next 1 s tick.
 */
const assert = require('assert'), fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '../apps/aref_eta/main.js'), 'utf8');
const F = require('../apps/aref_eta/eta/fullmap.js');
const body = /strip\.onThemeSwitch = (\(coming\) => \{[\s\S]*?\n {12}\});/.exec(src);
assert.ok(body, 'the switch is where the test looks for it');
let t = 0, q = [];
const later = (fn, ms) => q.push({ at: t + ms, fn: fn });
const run = (ms) => { const end = t + ms; for (;;) { q.sort((a, b) => a.at - b.at); if (!q.length || q[0].at > end) break; const x = q.shift(); t = x.at; x.fn(); } t = end; };
const sent = [];
const cr = { ready: true, effect: () => 7, uniform() {}, set: (r, o) => sent.push(['set', o]), animate: (r, o) => { sent.push(['anim', o.keys]); return 1; } };
const curtain = new F.Curtain({ cr: () => cr, note() {}, later: later, now: () => t });
const strip = {}, ctx = { settings: { get: () => true } };
const sw = new Function('strip', 'ctx', 'curtain', 'return ' + body[1])(strip, ctx, curtain);
sw(false); run(2000);
assert.strictEqual(sent.length, 0, 'back to Comfort: nothing drawn over the cluster');
sw(true); run(100);
assert.ok(sent.some((x) => x[0] === 'anim'), 'into Sport: the fade');
sw(false); run(150);
assert.ok(curtain.lifted, 'flipped back before Sport showed: it clears without waiting');
run(1000);
assert.strictEqual(curtain.level(), 0);
// the numbers on the music cover follow BMW's gauge: engine running in Comfort, none with it off, as they were while Sport has the cluster
{
    const g = /const gauge = (\(\) => \{[\s\S]*?\n {12}\});/.exec(src); assert.ok(g, 'the gauge is where the test looks for it');
    const d = {}, st = { mode: undefined, foreign: () => st.theme }, G = new Function('car', 'strip', 'note2', 'let gaugeNow = false, ran = false, carState = null; const numbersOn = () => null; return ' + g[1])({ data: () => d }, st, () => {});
    assert.strictEqual(G(), false, 'nothing known yet: none of ours');
    d.rpm = 0; d.stage = 'P'; st.mode = 'COMFORT'; assert.strictEqual(G(), 'off', 'engine off in Park');
    d.rpm = 700; assert.strictEqual(G(), true, 'started');
    d.stage = 'D'; d.rpm = 0; assert.strictEqual(G(), true, 'start-stop at a light: the numbers stay');
    d.rpm = 1500; st.mode = 'SPORT'; st.theme = true; assert.strictEqual(G(), true, 'Sport has the cluster: nothing made again');
    st.mode = 'COMFORT'; st.theme = false; assert.strictEqual(G(), true, 'back');
    st.mode = 'ECO PRO'; assert.strictEqual(G(), false, 'a gauge not traced');
    st.mode = 'COMFORT+'; assert.strictEqual(G(), true);
    d.rpm = null; assert.strictEqual(G(), true, 'no value for a moment: as it was');
    d.rpm = 0; d.stage = 'P'; assert.strictEqual(G(), 'off', 'parked, engine off: the numbers go');
}
console.log('eta_sport_back: ok');
