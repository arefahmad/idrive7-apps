'use strict';
// The held last word (kit/runtime/record.js textSweep's o.pop): letters swell about the word, the glow sits behind, the rest is untouched
const assert = require('assert'), path = require('path');
const { Recorder, OP } = require(path.join(__dirname, '..', 'kit', 'runtime', 'record.js'));
const quads = (text, o) => {
    const r = new Recorder(900, 200); r.textSweep(text, 100, 100, 50, '#ffffff', Object.assign({ font: 'label', literal: true, edge: 1e6, soft: 100, base: 0.5, lit: 1 }, o));
    const Q = []; for (let i = 0; i < r.n;) { assert.strictEqual(r.u[i], OP.GLYPHS); const k = r.u[i + 3], a = r.u[i + 2]; i += 4; for (let q = 0; q < k; q++, i += 8) Q.push([r.f[i], r.f[i + 1], r.f[i + 2], r.f[i + 3], a]); }
    return Q;
};
const plain = quads('of town'), none = quads('of town', { pop: () => null });
assert.deepStrictEqual(none, plain);                                             // settled: the very same picture
const big = quads('of town', { pop: (n) => (n >= 3 ? { s: 1.1, cx: 150, g: 0 } : null) });
assert.strictEqual(big.length, plain.length);
big.forEach((q, k) => { if (k < 2) assert.deepStrictEqual(q, plain[k]); else { assert.ok(Math.abs(q[2] / plain[k][2] - 1.1) < 1e-3); assert.ok(Math.abs((q[1] - 100) / (plain[k][1] - 100) - 1.1) < 1e-3); } });
const glow = quads('of town', { pop: (n) => (n >= 3 ? { s: 1, cx: 150, g: 1 } : null) });
assert.ok(glow.length > plain.length && glow.length < 250, String(glow.length));
console.log('ok   the held last word: swell, glow, and nothing else moves');
