'use strict';
// stage/handoff.js: between the no-lyrics stage and the lyrics page, nothing comes in where something still is (Jan 1)
const assert = require('assert'), H = require('../apps/aref_carlyrics/stage/handoff.js');
for (let f = 0; f <= 1.0001; f += 0.01) { const n = H.names(f); assert(!(n.old > 0 && n.neu > 0), 'two songs\' names at once at ' + f); }
assert.deepStrictEqual([H.names(0), H.names(1)], [{ old: 1, neu: 0 }, { old: 0, neu: 1 }]);
let p = H.parts(0, false, 1); assert(p.stage === 1 && p.lyrics === 0 && p.column === 0, 'starts where it was');
for (let t = 0, last = p; t <= 800; t += 10) { const q = H.parts(t, false, 1); assert(!(q.stage > 0 && (q.lyrics > 0 || q.column > 0)), 'lyrics over the big names at ' + t); assert(q.stage <= last.stage && q.lyrics >= last.lyrics && q.column >= last.column); last = q; }
p = H.parts(720, false, 1); assert(p.lyrics === 1 && p.column === 1 && p.stage === 0, 'all there by the end of the move');
p = H.parts(0, true, 0); assert(p.column === 1 && p.lyrics === 1); p = H.parts(200, true, 0); assert(p.column === 0 && p.lyrics === 0, 'gone before the big names start (220 ms)');
console.log('carlyrics_handoff: ok');
