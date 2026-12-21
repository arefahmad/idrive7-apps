// jpeg_decoder decode.sliced (Dec 21; the Huffman scan sliced too, and the quick 1/8 decode): the same pixels as decode(), in pieces with pauses between (so the app's frames
// keep coming while a cover decodes). Baseline 4:2:0, 4:2:2, 4:4:4 and greyscale pictures (a progressive one was checked
// by hand on Dec 21: ffmpeg can't write one here).
const path = require('path'), fs = require('fs'), os = require('os'), cp = require('child_process');
const dec = require(path.join(__dirname, '..', 'apps', 'aref_carlyrics', 'vendor', 'jpeg_decoder.js'));
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jpegsl-'));
const F = path.join(__dirname, 'fixtures');
const files = [path.join(F, 'cover.jpg'), path.join(F, 'cover_demo.jpg')];
try {
    for (const pf of ['yuvj420p', 'yuvj422p', 'yuvj444p', 'gray']) {
        const out = path.join(dir, pf + '.jpg');
        cp.execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', path.join(F, 'cover_demo.jpg'), '-vf', 'scale=600:600', '-pix_fmt', pf, out]);
        files.push(out);
    }
} catch (e) { console.log('(ffmpeg not here: the fixtures only)'); }
(async () => {
    let bad = 0;
    for (const f of files) {
        const buf = fs.readFileSync(f);
        const a = dec(buf, { useTArray: true, formatAsRGBA: true });
        let pauses = 0;
        const b = await dec.sliced(buf, { formatAsRGBA: true }, () => new Promise((r) => setImmediate(() => { pauses++; r(); })), 2);
        const same = a.width === b.width && a.height === b.height && Buffer.from(a.data).equals(Buffer.from(b.data));
        if (!same) bad++;
        console.log((same ? 'ok   ' : 'FAIL ') + path.basename(f) + ' ' + a.width + 'x' + a.height + ': the same pixels, in ' + pauses + ' pieces');
        const qa = dec(buf, { useTArray: true, dcOnly: true }), qb = await dec.sliced(buf, { dcOnly: true }, () => new Promise((r) => setImmediate(r)), 1);
        const qsame = qa.width === qb.width && Buffer.from(qa.data).equals(Buffer.from(qb.data));
        if (!qsame) bad++;
        console.log((qsame ? 'ok   ' : 'FAIL ') + path.basename(f) + ' quick (1/8): the same pixels');
    }
    if (bad) { console.log(bad + ' failed'); process.exit(1); } else console.log('all passed');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
