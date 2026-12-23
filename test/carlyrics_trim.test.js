'use strict';
/**
 * Car Lyrics' covers folder trim (Dec 20): the homelab pack puts thousands of files there; trimming must not scan them
 * (the old scan froze the app 4.5-4.9 s on the car) and must only ever delete the app's own oldest files, never the
 * pack's. Run: node test/carlyrics_trim.test.js
 */
const fs = require('fs'), os = require('os'), path = require('path'), Module = require('module');
const APP = path.join(__dirname, '..', 'apps', 'aref_carlyrics');
const FLAT = { './lyrics': path.join(APP, 'stage', 'lyrics.js'), './jpeg_decoder': path.join(APP, 'vendor', 'jpeg_decoder.js') };
const orig = Module._resolveFilename;
Module._resolveFilename = function (r, p, ...a) { return orig.call(this, FLAT[r] || r, p, ...a); };
const ART = require(path.join(APP, 'art', 'artwork.js'));
let failed = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'covers-trim-'));
for (let i = 0; i < 2000; i++) fs.writeFileSync(path.join(dir, 'pack' + i + '.jpg'), Buffer.alloc(8000));   // the pack's: 16 MB
const a = new ART.Artwork(() => Promise.reject(new Error('offline')), { info() {}, warn() {} }, undefined, { dir: dir, ownMax: 1000000 });
// our own covers: 30 of 100 KB (3 MB, over the 1 MB kept), saved over time
for (let i = 0; i < 30; i++) { a._trimAt = 0; a._save(path.join(dir, 'own' + i + '.jpg'), Buffer.alloc(100000)); }
setTimeout(() => {
a._trimAt = 0;
const t0 = process.hrtime(); a._trim(); const d = process.hrtime(t0), ms = d[0] * 1000 + d[1] / 1e6;
ok(ms < 20, 'a trim with 2,000 pack files in the folder takes no time on the app\'s thread', ms.toFixed(2) + ' ms');
setTimeout(() => {
    const names = fs.readdirSync(dir), own = names.filter((n) => /^own\d+\.jpg$/.test(n)).map((n) => Number(n.slice(3, -4))).sort((x, y) => x - y);
    ok(names.filter((n) => /^pack/.test(n)).length === 2000, 'the pack\'s files are all still there');
    ok(own.length >= 9 && own.length <= 11 && own[0] >= 19, 'only our own oldest went: the newest ~1 MB kept', own.length + ' kept, oldest kept #' + own[0]);
    const list = JSON.parse(fs.readFileSync(path.join(dir, '.own.json'), 'utf8'));
    ok(list.length === own.length, 'the list matches what is on disk', list.length + ' listed');
    console.log(failed ? failed + ' failed' : 'all passed');
    process.exit(failed ? 1 : 0);
}, 400);
}, 300);
