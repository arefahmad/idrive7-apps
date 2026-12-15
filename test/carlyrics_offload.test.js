'use strict';
/**
 * Car Lyrics' cover decoder process (art/decode_child.js, Dec 15): the same pictures as decoding in the app, the
 * app's thread free meanwhile, the soft picture skipped when the sharp one is quick, the page kept when it isn't,
 * and decoding in the app again when the process keeps stopping. Run: node test/carlyrics_offload.test.js
 * (The process needs the installed, flat layout: the files are copied side by side into a temporary folder first.)
 */
const fs = require('fs'), os = require('os'), path = require('path');
const APP = path.join(__dirname, '..', 'apps', 'aref_carlyrics');
const flat = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-flat-'));
['art/artwork.js', 'art/decode_child.js', 'stage/lyrics.js', 'vendor/jpeg_decoder.js'].forEach((p) => fs.copyFileSync(path.join(APP, p), path.join(flat, path.basename(p))));
const ART = require(path.join(flat, 'artwork.js'));
const buf = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
const log = { info() {}, warn() {} };
const eq = (a, b) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.length), Buffer.from(b.buffer, b.byteOffset, b.length)) === 0;
let failed = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cl-cv-'));
    const here = new ART.Artwork(() => Promise.reject(new Error('offline')), log, undefined, { dir: dir });
    const off = new ART.Artwork(() => Promise.reject(new Error('offline')), log, undefined, { dir: dir, offload: true });
    const a = here.fromJpeg(buf), q0 = here.quickFromJpeg(buf);
    await off._decode(buf, { dcOnly: true });        // (the process started)

    let lag = 0, last = Date.now();
    const iv = setInterval(() => { const n = Date.now(); lag = Math.max(lag, n - last - 5); last = n; }, 5);
    const b = await off._decode(buf, {});
    clearInterval(iv);
    ok(eq(a.cover, b.cover) && eq(a.blur, b.blur) && eq(a.blur2, b.blur2) && a.blobs.every((x, i) => eq(x, b.blobs[i])) && String(a.tint) === String(b.tint), 'the same cover, page and colours as decoding here');
    ok(lag < 40, 'the app\'s thread stays free meanwhile', 'worst stall ' + lag + ' ms');
    const q = await off._decode(buf, { dcOnly: true });
    ok(eq(q0.cover, q.cover), 'the same soft picture');
    const s = await off._decode(buf, { reuse: q });
    ok(s.blur === q.blur && s.blobs === q.blobs && eq(s.cover, a.cover), 'the sharp picture keeps the soft one\'s page');

    // a cached cover: straight to sharp, no soft picture in between
    const track = { title: 'T', artist: 'A', album: 'B' }, k = ART.Artwork.key(track);
    fs.writeFileSync(off._file(k), buf);
    const puts = []; const put0 = off._put.bind(off); off._put = (kk, v) => { puts.push(v.soft ? 'soft' : 'sharp'); put0(kk, v); };
    off.want = { k: k, since: Date.now() };
    const v = await off._load(track);
    ok(v && v.state === 'ready' && !v.soft && puts.indexOf('soft') < 0, 'a quick sharp picture: no soft one first', 'puts ' + JSON.stringify(puts));
    await wait(300);
    const r = await off._rawAsync(off._file(k));
    ok(r && eq(r.cover, a.cover) && eq(r.blur, a.blur), 'kept pixels (.rgba.z) read in the process');

    // a slow sharp picture: the soft one shows, then the sharp one with the same page
    const job0 = off._job.bind(off);
    off._job = (m) => (m.dcOnly ? job0(m) : wait(500).then(() => job0(m)));
    puts.length = 0; off.cache.clear();
    const track2 = { title: 'T2', artist: 'A', album: 'C' }, k2 = ART.Artwork.key(track2);
    fs.writeFileSync(off._file(k2), buf);
    off.want = { k: k2, since: Date.now() };
    const v2 = await off._load(track2);
    const soft2 = puts.indexOf('soft') >= 0, shown = off.cache.get(k2);
    ok(soft2 && v2 && !v2.soft, 'a slow sharp picture: the soft one first', 'puts ' + JSON.stringify(puts));
    ok(shown && shown.soft && v2.blur === shown.blur && v2.blobs === shown.blobs, 'then the sharp one on the same page (only the cover sharpens)');
    off._job = job0;

    // in the app (the default since Dec 15: the process was 2-9 s a cover on the car): the sharp picture keeps the
    // soft one's page too, and doesn't make it again
    const t0 = Date.now(); const full = here.fromJpeg(buf); const tFull = Date.now() - t0;
    const t1 = Date.now(); const re = here.fromJpeg(buf, null, q); const tRe = Date.now() - t1;
    ok(re.blur === q.blur && re.blobs === q.blobs && eq(re.cover, full.cover), 'in the app: the sharp picture keeps the soft one\'s page', 'decode ' + tFull + ' ms, with the page kept ' + tRe + ' ms');

    // the process keeps stopping: decoding here
    for (let i = 0; i < 3; i++) { if (off._off && off._off.ch) { off._off.ch.kill(); await wait(150); } await off._decode(buf, {}); }
    const c = await off._decode(buf, {});
    ok(off._off === false && eq(c.cover, a.cover), 'stopped 3 times: decodes here, same picture');
    const bad = await off._decode(Buffer.from('nope'), {}).then(() => false, () => true);
    ok(bad, 'a broken JPEG is an error, not a hang');
    console.log(failed ? failed + ' failed' : 'all passed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.log('FAIL', e); process.exit(1); });
