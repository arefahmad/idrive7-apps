'use strict';
// Artwork (Car Lyrics and ETA Bar's widget): a skip must never give one song the picture the car wrote for the next
// (car log 2026-12-30 02:21: "Since U Been Gone" -> "Raindance", the old song's lookup took Raindance's file, kept
// and shared it as its own). A fake car folder (opts.carDir), real timers.
//   node test/artwork_skip.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const APP = path.join(__dirname, '..', 'apps', 'aref_carlyrics');
const Module = require('module'), resolve0 = Module._resolveFilename;
const FLAT = { './lyrics': path.join(APP, 'stage', 'lyrics.js'), './jpeg_decoder': path.join(APP, 'vendor', 'jpeg_decoder.js') };
Module._resolveFilename = function (req) { return FLAT[req] || resolve0.apply(this, arguments); };
const ART = require(path.join(APP, 'art', 'artwork.js'));

const quiet = { info() {}, warn() {} };
const JPG_A = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')), JPG_B = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
const PX = 96;
const ref = new ART.Artwork(null, quiet, undefined, { px: PX, blur: false });
const LOOK_A = ref.fromJpeg(JPG_A).look, LOOK_B = ref.fromJpeg(JPG_B).look;
const SONG_A = { title: 'Since U Been Gone', artist: 'Kelly Clarkson', album: 'Breakaway' };
const SONG_B = { title: 'Raindance', artist: 'Dave', album: 'Psychodrama' };
const keyOf = (t) => ART.Artwork.key(t);
let fails = 0;
const check = (ok, name, detail) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '  (' + detail + ')' : '')); if (!ok) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'artskip-' + n + '-'));
const isA = (e) => !!(e && e.look && ART.sameLook(e.look, LOOK_A)), isB = (e) => !!(e && e.look && ART.sameLook(e.look, LOOK_B));
const exists = (f) => !!f && fs.existsSync(f);

/** An Artwork offline, with a fake car folder, its own disk folder and shared folder. */
function make(extra) {
    const d = { car: tmp('car') + '/', dir: tmp('dir'), shared: tmp('shared') };
    const shown = [];
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), quiet, undefined,
        Object.assign({ px: PX, blur: false, dir: d.dir, shared: d.shared, carDir: d.car, onCarFile: (t, f) => shown.push(t.title) }, extra));
    a.d = d; a.shown = shown;
    return a;
}
/** As the app: the current song asked for every 20 ms. */
async function drive(a, t, ms) { let e = null; for (const end = Date.now() + ms; Date.now() < end; await wait(20)) e = a.get(t); return e; }
/** The song's kept file on disk, and its marks. */
const kept = (a, t) => a._file(keyOf(t));
const carMark = (a, t) => exists(kept(a, t) + '.car');
const sharedCopy = (a, t) => exists(a._sharedFile(t, true));
const keepA = (a, mark) => { fs.writeFileSync(kept(a, SONG_A), JPG_A); if (mark) fs.writeFileSync(kept(a, SONG_A) + mark, ''); };
const carWrites = (a, name, buf) => fs.writeFileSync(a.d.car + name, buf);

(async () => {
    // 0. quick skips (Jan 1, Aref: the widget's cover 0.6-0.9 s after the title): the car's file is looked for at once, and the cluster gets it before our own decode
    {
        let asked = 0; const a = make({ onCarFile: (t) => { a.shown.push(t.title); if (t.title === SONG_B.title && !a.at) a.at = Date.now(); } }); a.request = () => { asked++; return Promise.reject(new Error('offline')); };
        await drive(a, SONG_A, 60); await drive(a, { title: 'Passed', artist: 'X', album: 'Y' }, 60); carWrites(a, 'cover_1.jpg', JPG_A);      // (the picture of a song already left, just before the skip)
        await wait(15); a.get(SONG_B); await drive(a, SONG_B, 60);
        check(a.shown.indexOf(SONG_B.title) < 0, 'quick skip: a picture written just before it is not taken for the new song');
        const w = Date.now(); carWrites(a, 'cover_2.jpg', JPG_B); await drive(a, SONG_B, 900);
        check(a.at && a.at - w < 130 && isB(a.cache.get(keyOf(SONG_B))), 'quick skip: the cover is handed over as soon as the car has it', (a.at || 0) - w + ' ms after');
        check(a.shown.filter((x) => x === SONG_B.title).length === 1, 'quick skip: handed over once');
        const b = make(); let n = 0; b.request = () => { n++; return Promise.reject(new Error('offline')); }; fs.rmdirSync(b.d.car);
        for (let i = 0; i < 5; i++) await drive(b, { title: 'S' + i, artist: 'X', album: 'Y' }, 120);
        check(n <= 1 && asked === 0, 'quick skips: nothing searched on the internet but the first', n + asked); n = 0;
        await drive(b, { title: 'S4', artist: 'X', album: 'Y' }, 500); check(n > 0, 'a song that stays: searched', n);
    }
    // 1. A's cover is on disk (not known to be the car's); get() looks in the car's folder; skip to B; the car writes B's file
    {
        const a = make(); keepA(a);
        await drive(a, SONG_A, 700);                       // kept cover shown, then the car's folder watched for A (~2.4 s)
        check(isA(a.cache.get(keyOf(SONG_A))), 'A: the kept cover shown first');
        await wait(10); a.get(SONG_B);                     // skip
        await wait(40); carWrites(a, 'cover_2.jpg', JPG_B);// the car writes B's picture
        await drive(a, SONG_B, 1500);
        const eA = a.cache.get(keyOf(SONG_A)), eB = a.cache.get(keyOf(SONG_B));
        check(isA(eA), 'skip: A\'s entry is still A\'s picture', eA ? (isB(eA) ? 'it holds B\'s picture' : 'src ' + eA.src) : 'no entry');
        check(!carMark(a, SONG_A) && fs.readFileSync(kept(a, SONG_A)).equals(JPG_A), 'skip: A\'s kept file is not marked as the car\'s, still A\'s bytes');
        check(!sharedCopy(a, SONG_A), 'skip: nothing shared under A');
        check(isB(eB) && eB.src === 'car', 'skip: B got its own picture from the car', eB ? eB.src : 'no entry');
        check(a.shown.indexOf('Since U Been Gone') < 0, 'skip: A never announced a car file (onCarFile)', a.shown.join(','));
        // back to A: still A's
        const back = await drive(a, SONG_A, 500);
        check(isA(back), 'back to A: its own picture');
        // and the other way round: skip to B again, the car writes A's file again
        await drive(a, SONG_B, 200);
        carWrites(a, 'cover_1.jpg', JPG_A);
        await drive(a, SONG_A, 400);
        check(isB(a.cache.get(keyOf(SONG_B))), 'the other way round: B still B\'s picture');
        check(!carMark(a, SONG_B) && !sharedCopy(a, SONG_B) || isB(a.cache.get(keyOf(SONG_B))) && fs.readFileSync(kept(a, SONG_B)).equals(JPG_B), 'the other way round: B\'s kept/shared files hold B\'s picture only');
    }
    // 1b. A has no cover at all yet, is skipped past, and asked for again: its lookup runs again and gets its picture
    {
        const a = make();
        await drive(a, SONG_A, 100);                       // _load for A polls the car's folder
        await drive(a, SONG_B, 300);                       // skip (the old loop must stop)
        check(a.busy.size <= 1, 'skipped lookup let go (busy)', 'busy ' + a.busy.size);
        await drive(a, SONG_A, 200); carWrites(a, 'cover_1.jpg', JPG_A);
        const e = await drive(a, SONG_A, 1200);
        check(isA(e) && e.src === 'car', 'back to a skipped song: looked up again, A\'s picture from the car', e && e.state + ' ' + e.src);
    }
    // 2. want follows every get(), cached songs too (the next song's 'began' comes from the last time the current one was asked)
    {
        const a = make({ trustReady: true });
        fs.writeFileSync(kept(a, SONG_A), JPG_A); fs.writeFileSync(kept(a, SONG_A) + '.album', '');
        fs.writeFileSync(kept(a, SONG_B), JPG_B); fs.writeFileSync(kept(a, SONG_B) + '.album', '');
        await drive(a, SONG_A, 300); await drive(a, SONG_B, 300);
        check(a.cache.get(keyOf(SONG_A)) && a.cache.get(keyOf(SONG_B)), 'both songs cached');
        const t = Date.now(); a.get(SONG_A);               // back to a cached song
        check(a.want.k === keyOf(SONG_A), 'cached song: want names it', String(a.want.k));
        await wait(30); a.get(SONG_A);
        const SONG_C = { title: 'Third', artist: 'Someone', album: 'Else' };
        a.get(SONG_C);
        check(a.want.k === keyOf(SONG_C) && a.want.began >= t, 'next song began after the cached one was last asked', (a.want.began - t) + ' ms');
    }
    // 3. a picture the car writes late (4 s+ into the song) may be the next song's: not saved or shared for 2.5 s
    {
        // 3a. early picture: at once
        const a = make();
        a.get(SONG_A); carWrites(a, 'cover_1.jpg', JPG_A);
        await drive(a, SONG_A, 500);
        check(isA(a.cache.get(keyOf(SONG_A))) && carMark(a, SONG_A) && sharedCopy(a, SONG_A), 'early picture: kept, marked and shared at once');
        // 3b. late picture, the song changes within 2.5 s: gone again, nothing kept or shared; no earlier entry
        const b = make();
        b.get(SONG_A); b.want.began -= 6000; b.want.since -= 6000;
        carWrites(b, 'cover_2.jpg', JPG_B);               // B's picture, the title not here yet
        await drive(b, SONG_A, 400);
        check(isB(b.cache.get(keyOf(SONG_A))), 'late: shown meanwhile');
        check(!exists(kept(b, SONG_A)) && !sharedCopy(b, SONG_A), 'late: not kept or shared yet');
        b.get(SONG_B);                                      // the title arrives
        check(!b.cache.get(keyOf(SONG_A)), 'late, song changed: the picture is out of the cache again');
        await drive(b, SONG_B, 3000);
        check(!exists(kept(b, SONG_A)) && !sharedCopy(b, SONG_A), 'late, song changed: nothing kept or shared under A', 'B: ' + (isB(b.cache.get(keyOf(SONG_B))) ? 'its own picture' : 'no picture'));
        // 3c. the same with an earlier entry: it comes back
        const c = make(); keepA(c);
        await drive(c, SONG_A, 700);
        c.want.began -= 6000; c.want.since -= 6000;
        carWrites(c, 'cover_2.jpg', JPG_B);
        for (let i = 0; i < 100 && !(c.cache.get(keyOf(SONG_A)) || {}).fromCar && (c.cache.get(keyOf(SONG_A)) || {}).src !== 'car'; i++) await drive(c, SONG_A, 30);
        check((c.cache.get(keyOf(SONG_A)) || {}).src === 'car', 'late over an earlier entry: replaced meanwhile');
        c.get(SONG_B);
        const back = c.cache.get(keyOf(SONG_A));
        check(isA(back) && back.src === 'disk', 'late, song changed: the earlier entry is back', back && back.src);
        await wait(2800);
        check(!carMark(c, SONG_A) && !sharedCopy(c, SONG_A), 'late, song changed: no mark, no shared copy');
        // 3e. the car writes the next song's picture twice into this song's file (Dec 30, bug check): the first is not kept either
        const cd = '/tmp/mediaramdisk_test' + process.pid + '/'; fs.mkdirSync(cd);
        const w = make({ carDir: cd }), file = cd + 'cover_1.jpg', named = Object.assign({ cover: file }, SONG_A);
        fs.writeFileSync(file, JPG_A); await drive(w, named, 600);
        w.want.began -= 6000; w.want.since -= 6000; await wait(300);
        fs.writeFileSync(file, JPG_B); await drive(w, named, 1300);
        fs.writeFileSync(file, JPG_B); await drive(w, named, 1400);
        check(isB(w.cache.get(keyOf(SONG_A))), 'late twice: shown meanwhile');
        w.get(SONG_B); await wait(200);
        check(isA(w.cache.get(keyOf(SONG_A))), 'late twice, song changed: the first entry is back');
        await wait(2800);
        check(fs.readFileSync(kept(w, SONG_A)).equals(JPG_A), 'late twice, song changed: the kept file is still its own');
        fs.readdirSync(cd).forEach((n) => fs.unlinkSync(cd + n)); fs.rmdirSync(cd);
        // 3f. a wrong cover kept by an older version is gone before the very first look
        const dir0 = tmp('dir0'), f0 = path.join(dir0, path.basename(kept(w, SONG_A)));
        fs.writeFileSync(f0, JPG_B); fs.writeFileSync(f0 + '.car', ''); fs.writeFileSync(path.join(dir0, '.own.json'), JSON.stringify([{ n: path.basename(f0), b: 100, t: 1 }]));
        const z = make({ dir: dir0, trustReady: true }); z.get(SONG_A); await wait(700);
        check(!isB(z.get(SONG_A)), 'a wrong cover from before: never read, asked for at once after the start');
        // 3d. late picture, the song stays: kept and shared after 2.5 s
        const d = make();
        d.get(SONG_A); d.want.began -= 6000; d.want.since -= 6000;
        carWrites(d, 'cover_1.jpg', JPG_A);
        await drive(d, SONG_A, 500);
        check(!carMark(d, SONG_A) && !sharedCopy(d, SONG_A), 'late, song stays: not yet at 0.5 s');
        await drive(d, SONG_A, 2500);
        check(isA(d.cache.get(keyOf(SONG_A))) && carMark(d, SONG_A) && sharedCopy(d, SONG_A), 'late, song stays: kept, marked and shared after 2.5 s');
    }
    // 4. once, in both apps: our own covers marked as the car's are removed (the homelab's are not in our list)
    for (const trust of [false, true]) {
        const dir = tmp('clean');
        const mk = (n, mark) => { fs.writeFileSync(path.join(dir, n), JPG_A); if (mark) fs.writeFileSync(path.join(dir, n + mark), ''); };
        mk('x1.jpg', '.car'); mk('x2.jpg'); mk('x3.jpg', '.album'); mk('h1.jpg', '.car');     // h1: the homelab's, not listed
        fs.writeFileSync(path.join(dir, '.own.json'), JSON.stringify(['x1.jpg', 'x2.jpg', 'x3.jpg'].map((n) => ({ n: n, b: 100, t: 1 }))));
        const a = new ART.Artwork(null, quiet, undefined, { px: PX, blur: false, dir: dir, trustReady: trust });
        await wait(300);
        const lbl = ' (trustReady ' + trust + ')';
        check(!exists(path.join(dir, 'x1.jpg')) && !exists(path.join(dir, 'x1.jpg.car')), 'cleanup: our car-marked cover and its mark removed' + lbl);
        check(exists(path.join(dir, 'x2.jpg')) && exists(path.join(dir, 'x3.jpg')) && exists(path.join(dir, 'x3.jpg.album')), 'cleanup: our other covers kept' + lbl);
        check(exists(path.join(dir, 'h1.jpg')) && exists(path.join(dir, 'h1.jpg.car')), 'cleanup: the homelab\'s car-marked cover kept' + lbl);
        check(a._ownList().map((x) => x.n).sort().join() === 'x2.jpg,x3.jpg', 'cleanup: our list matches', a._ownList().map((x) => x.n).join());
        check(exists(path.join(dir, '.car-marks-v4')), 'cleanup: flag written' + lbl);
        mk('x4.jpg', '.car'); fs.writeFileSync(path.join(dir, '.own.json'), JSON.stringify([{ n: 'x4.jpg', b: 100, t: 1 }]));
        new ART.Artwork(null, quiet, undefined, { px: PX, blur: false, dir: dir, trustReady: trust });
        await wait(200);
        check(exists(path.join(dir, 'x4.jpg')) && exists(path.join(dir, 'x4.jpg.car')), 'cleanup: runs only once' + lbl);
    }
    // 5. speed: Car Lyrics' trusted kept cover is shared for the other app; the widget picks the shared copy up at once
    {
        const lyr = make({ trustReady: true });
        keepA(lyr, '.car');
        await drive(lyr, SONG_A, 400);
        check(isA(lyr.cache.get(keyOf(SONG_A))), 'speed: Car Lyrics shows its kept cover');
        await wait(100);
        check(sharedCopy(lyr, SONG_A), 'speed: Car Lyrics shared its trusted kept cover');
        // the widget: only the title-and-artist copy (no marks), the shared copy beside it
        const w = make({ shared: lyr.d.shared });
        fs.writeFileSync(w._file(norm2(SONG_A)), JPG_B);   // an untrusted kept copy: another picture, to see which one wins
        const t0 = Date.now(); let e = null;
        while (Date.now() - t0 < 3000 && !(e = w.get(SONG_A)).cover) await wait(10);
        const ms = Date.now() - t0;
        await wait(50); e = w.get(SONG_A);
        check(isA(e) && e.src === 'car' && ms < 300, 'speed: the widget took the shared copy at once', ms + ' ms, ' + (e && e.src));
    }
    if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all passed');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
function norm2(t) { return ART.Artwork.key({ title: t.title, artist: t.artist, album: '' }); }
