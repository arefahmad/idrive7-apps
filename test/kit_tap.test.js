'use strict';
// The kit's tap on a page (kit/runtime/display.js _touch): a press and its release on the page, nothing else
const assert = require('assert'), path = require('path');
const M = require(path.join(__dirname, '..', 'kit', 'runtime', 'display.js')), D = M.Display || M;
const run = async (steps) => {
    let taps = 0, target = 0;
    const d = Object.create(D.prototype);
    Object.assign(d, { tabs: [], pageTargets: [{ x: 0, y: 0, w: 50, h: 50, key: 'b', run: () => { target++; } }], place: { scale: 1, ox: 0, oy: 0, h: 1000, x: 0 },
        barH: () => 0, buttons: () => [], own: () => true, _repaint() {}, onTap: () => { taps++; }, log: { info() {}, warn() {}, error(m, e) { throw e || new Error(m); } } });
    steps.forEach((s) => d._touch(s[0], s[1], s[2]));
    await Promise.resolve(); await Promise.resolve();
    return [taps, target];
};
(async () => {
    assert.deepStrictEqual(await run([[1, 200, 200], [3, 205, 203]]), [1, 0]);                    // a tap
    assert.deepStrictEqual(await run([[1, 200, 200], [3, 300, 200]]), [0, 0]);                    // a swipe
    assert.deepStrictEqual(await run([[1, 45, 20], [3, 55, 20]]), [0, 0]);                        // slid off a button
    assert.deepStrictEqual(await run([[3, 200, 200]]), [0, 0]);                                   // a release alone
    assert.deepStrictEqual(await run([[1, 200, 200], [3, 200, 200], [3, 200, 200]]), [1, 0]);     // a second release
    assert.deepStrictEqual(await run([[1, 45, 20], [3, 45, 20], [3, 55, 20]]), [0, 1]);           // a button, then a stray release
    console.log('ok   taps: only a press and its release on the page');
    process.exit(0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
