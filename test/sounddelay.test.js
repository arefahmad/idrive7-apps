'use strict';
const assert = require('assert'), fs = require('fs'), os = require('os'), path = require('path'), { soundDelay } = require('../apps/aref_carlyrics/car/sounddelay.js');
const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'cpd-')), 'ms'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
    let t = Date.now(); const said = [], e = soundDelay({ file: f, now: () => t, changed: (x) => said.push(x) });
    const look = async () => { t += 1001; e(); await wait(30); return e(); };
    assert.strictEqual(await look(), 0, 'no file: as ever');
    fs.writeFileSync(f, '450 ' + t); assert.strictEqual(await look(), 550); fs.writeFileSync(f, '1000 ' + t); assert.strictEqual(await look(), 0);
    fs.writeFileSync(f, '350 ' + t); assert.strictEqual(await look(), 650); t += 20000; assert.strictEqual(await look(), 0, 'the helper gone: 0 again');
    fs.writeFileSync(f, 'rubbish'); assert.strictEqual(await look(), 0); fs.writeFileSync(f, '20 ' + t); assert.strictEqual(await look(), 0);
    assert.deepStrictEqual(said, [550, 0, 650, 0]); console.log('sounddelay: ok');
})().catch((x) => { console.log('FAIL ' + x.stack); process.exit(1); });
