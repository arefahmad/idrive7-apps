'use strict';
// Car Watch's fault scan (apps/aref_carwatch/sections/watch.js collect): silence and refusals clear nothing, the engine is asked by itself
const assert = require('assert'), path = require('path');
const FW = require(path.join(__dirname, '..', 'apps', 'aref_carwatch', 'sections', 'watch.js'));
const parse = (u) => (u[0] === 0x59 ? { ok: true, dtcs: u.slice(1).map((c) => ({ code: 'C' + c, status: 9 })) } : { ok: false, dtcs: [] });
(async () => {
    const asked = [], ask = (a) => { asked.push(a); return Promise.resolve(a === 0x12 ? [0x59, 5] : a === 0x18 ? [0x7F, 0x19, 0x22] : null); };
    const by = await FW.collect(new Map([[0x10, [0x59, 1, 2]], [0x40, [0x7F, 0x19, 0x22]], [0x60, [0x59]]]), parse, ask);
    assert.deepStrictEqual(Array.from(by.keys()).sort(), [0x10, 0x12, 0x60]); assert.deepStrictEqual(asked, [0x12, 0x18, 0x29]); assert.strictEqual(by.get(0x12)[0].code, 'C5');
    const first = FW.scanOf(by, 1), again = FW.scanOf(await FW.collect(new Map([[0x10, [0x7F, 0x19, 0x22]], [0x60, [0x59]]]), parse, () => Promise.reject(new Error('busy'))), 2);
    assert.strictEqual(FW.compare(first, again, {}).length, 0, 'a refusal is no cleared fault'); assert.ok(again.faults['10:C1'] && again.faults['12:C5']);
    const cleared = FW.scanOf(await FW.collect(new Map([[0x10, [0x59, 2]], [0x12, [0x59]]]), parse, () => Promise.resolve(null)), 3);
    assert.deepStrictEqual(FW.compare(again, cleared, {}).map((e) => e.kind + e.ecu + e.code).sort(), ['gone10C1', 'gone12C5']);
    assert.strictEqual((await FW.collect(new Map(), parse, () => { throw new Error('asked'); })).size, 0);
    console.log('ok   the engine is asked by itself; silence and refusals clear nothing'); process.exit(0);
})().catch((e) => { console.log('FAIL ' + e.stack); process.exit(1); });
