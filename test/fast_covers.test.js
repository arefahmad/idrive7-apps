'use strict';
// A song's cover on the cluster fast (Dec 30, a drive's 47 skips: ETA Bar's widget ~1.4 s after the change, Car Lyrics' ~0.3 s):
// a known cover goes to the cluster tool by name at once (FastStart), Car Lyrics shares its kept covers ahead (prefetch), the same
// unchanged car file is decoded once, and a rewritten file with the same picture is no new cover. Fake car folder, shared folder
// and cluster tool; real timers.
//   node test/fast_covers.test.js
const fs = require('fs'), os = require('os'), path = require('path');
const APP = path.join(__dirname, '..', 'apps', 'aref_carlyrics');
const Module = require('module'), resolve0 = Module._resolveFilename;
const FLAT = { './lyrics': path.join(APP, 'stage', 'lyrics.js'), './jpeg_decoder': path.join(APP, 'vendor', 'jpeg_decoder.js') };
Module._resolveFilename = function (req) { return FLAT[req] || resolve0.apply(this, arguments); };
const ART = require(path.join(APP, 'art', 'artwork.js'));

const quiet = { info() {}, warn() {} };
const JPG_A = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')), JPG_B = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
const PX = 96;
const SONG_A = { title: 'Since U Been Gone', artist: 'Kelly Clarkson', album: 'Breakaway' };
const SONG_B = { title: 'Raindance', artist: 'Dave', album: 'Psychodrama' };
const keyOf = (t) => ART.Artwork.key(t);
let fails = 0;
const check = (ok, name, detail) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (detail ? '  (' + detail + ')' : '')); if (!ok) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), 'fastcov-' + n + '-'));
const exists = (f) => !!f && fs.existsSync(f);

function make(extra) {
    const d = { car: tmp('car') + '/', dir: tmp('dir'), shared: tmp('shared') };
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), quiet, undefined, Object.assign({ px: PX, blur: false, dir: d.dir, shared: d.shared, carDir: d.car }, extra));
    a.d = d; a.decodes = 0;
    const was = a.fromJpegLater.bind(a);
    a.fromJpegLater = (b) => { a.decodes++; return was(b); };
    return a;
}
const kept = (a, t) => a._file(keyOf(t));
const keep = (a, t, buf, mark) => { fs.writeFileSync(kept(a, t), buf); if (mark) fs.writeFileSync(kept(a, t) + mark, ''); };
const share = (a, t, buf) => { a._shareDir(); fs.writeFileSync(a._sharedFile(t, true), buf); };
/** The cluster tool's client and the widget's slot, as far as FastStart looks. */
function fakeSlot(shared) {
    const s = { cr: { jpegShared: shared }, sent: null, calls: [], refuse: false,
        showCarCover(title, file) {
            this.calls.push(title + ' <- ' + file);
            if (this.refuse) return false;
            this.sent = { title: title, file: file, px: null }; return true;
        } };
    return s;
}
const logger = () => { const L = { lines: [], info(x) { L.lines.push(x); }, warn(x) { L.lines.push('WARN ' + x); } }; return L; };

(async () => {
    // A. a shared cover known right: handed over at once, before any decode; the app's decode waits, then comes once
    {
        const a = make(), slot = fakeSlot(true), log = logger(), fast = new ART.FastStart(a, () => slot, log);
        share(a, SONG_A, JPG_A);
        fast.changed();
        const t0 = Date.now(), f = fast.tick(SONG_A);
        check(slot.calls.length === 1 && slot.calls[0].indexOf(a._sharedFile(SONG_A, true)) > 0, 'A: the shared file handed to the cluster at once', slot.calls.join());
        check(Date.now() - t0 < 50 && a.decodes === 0 && !a.cache.get(keyOf(SONG_A)), 'A: before any decode or lookup', (Date.now() - t0) + ' ms, ' + a.decodes + ' decodes');
        check(f.defer === true && f.dir === 1, 'A: our own decode waits, direction on');
        // the app's loop: get() only when not deferred
        const tick = (t) => { const x = fast.tick(t); if (!x.defer) a.get(t); fast.after(t, a.cache.get(keyOf(t))); return x; };
        await wait(600); tick(SONG_A);
        check(a.decodes === 0 && slot.calls.length === 1, 'A: 0.6 s later still no decode, no second change');
        fast.song.nativeAt -= 2000;                 // the cover has been up long enough
        let x = tick(SONG_A); for (let i = 0; i < 100 && !(a.cache.get(keyOf(SONG_A)) || {}).cover; i++) { await wait(20); x = tick(SONG_A); }
        check(x.defer === false && a.decodes === 1 && a.cache.get(keyOf(SONG_A)) && a.cache.get(keyOf(SONG_A)).state === 'ready', 'A: later (idle) our decode comes, once', a.decodes + ' decodes');
        check(slot.calls.length === 1, 'A: the cluster was not sent a second cover');
        const line = log.lines.filter((l) => /^skip: "Since/.test(l))[0] || '';
        check(/title seen \+\d+ ms, cover from shared \+\d+ ms, sent natively \+\d+ ms/.test(line), 'F: one line with the stages', line);
        check(log.lines.filter((l) => /^skip: "Since/.test(l)).length === 1, 'F: one line a song');
    }
    // A. an older cluster tool (no jpegShared): today's path, nothing handed over, nothing deferred
    {
        const a = make(), slot = fakeSlot(false), fast = new ART.FastStart(a, () => slot, logger());
        share(a, SONG_A, JPG_A);
        const f = fast.tick(SONG_A);
        check(slot.calls.length === 0 && !f.defer, 'older tool: no file handed over, no wait');
    }
    // A. nothing known at the change; Car Lyrics shares its kept copy a moment later: handed over then, without waiting for the app's next tick
    {
        const a = make(), slot = fakeSlot(true), fast = new ART.FastStart(a, () => slot, logger());
        fast.tick(SONG_A);
        check(slot.calls.length === 0, 'late share: nothing at the change');
        await wait(200); share(a, SONG_A, JPG_A); await wait(90);
        check(slot.calls.length === 1 && fast.song.native, 'late share: handed over within 90 ms of the other app sharing it', slot.calls.join());
        fast.tick(SONG_B); fast.tick({ title: 'Third', artist: 'X', album: 'Y' }); share(a, SONG_B, JPG_B); await wait(90);
        check(slot.calls.length === 1, 'late share: a song skipped past is not handed over');
    }
    // Car Lyrics: the kept cover is shared as the song changes, before it is decoded
    {
        const a = make({ trustReady: true }); keep(a, SONG_A, JPG_A, '.car'); keep(a, SONG_B, JPG_B);
        a.get(SONG_A); await wait(25);
        check(exists(a._sharedFile(SONG_A, true)), 'kept cover shared within 25 ms of the change');
        a.get(SONG_B); await wait(40); check(!exists(a._sharedFile(SONG_B, true)), 'an unmarked one is not');
    }
    // A. a shared file of another song is not this song's
    {
        const a = make(), slot = fakeSlot(true), fast = new ART.FastStart(a, () => slot, logger());
        share(a, SONG_B, JPG_B);
        const f = fast.tick(SONG_A);
        check(slot.calls.length === 0 && !f.defer, 'another song\'s shared file: not handed over');
        // a file too small to be a picture
        share(a, SONG_A, Buffer.alloc(20));
        fast.tick(SONG_B); const g = fast.tick(SONG_A);
        check(slot.calls.filter((c) => /Since U/.test(c)).length === 0, 'a stub file: not handed over');
    }
    // B. our own kept cover with a mark: copied to the shared folder, then handed over (and not an unmarked one)
    {
        const a = make(), slot = fakeSlot(true), fast = new ART.FastStart(a, () => slot, logger());
        keep(a, SONG_A, JPG_A, '.car'); keep(a, SONG_B, JPG_B);
        const f = fast.tick(SONG_A);
        check(f.defer === true && slot.calls.length === 0, 'B: kept cover with a mark: waits for its copy (a few ms), no decode', a.decodes + '');
        await wait(100); fast.tick(SONG_A);
        const out = a._sharedFile(SONG_A, true);
        check(slot.calls.length === 1 && slot.calls[0].indexOf(out) > 0 && fs.readFileSync(out).equals(JPG_A), 'B: handed over from the shared copy of the kept cover', slot.calls.join());
        check(a.decodes === 0, 'B: nothing decoded for it', a.decodes + '');
        const g = fast.tick(SONG_B); await wait(400); const h = fast.tick(SONG_B);
        check(slot.calls.length === 1 && !h.defer && !exists(a._sharedFile(SONG_B, true)), 'B: an unmarked kept cover is not shared or handed over');
    }
    // skipping back and forth fast: the copy for a song skipped past is never handed over late; directions as Car Lyrics' songDir
    {
        const a = make(), slot = fakeSlot(true), fast = new ART.FastStart(a, () => slot, logger());
        keep(a, SONG_A, JPG_A, '.car'); keep(a, SONG_B, JPG_B, '.album');
        const d = [];
        d.push(fast.tick(SONG_A).dir); d.push(fast.tick(SONG_B).dir); d.push(fast.tick(SONG_A).dir);      // A, on to B, back to A
        d.push(fast.tick({ title: 'Third', artist: 'X', album: 'Y' }).dir);
        check(d.join() === '1,1,-1,1', 'directions: next 1, previous -1 (as Car Lyrics)', d.join());
        await wait(150);
        check(slot.calls.length === 0, 'fast back and forth: no copy handed over after its song was skipped past', slot.calls.join());
        const e = fast.tick(SONG_A); await wait(100); fast.tick(SONG_A);
        check(slot.calls.length === 1 && slot.calls[0].indexOf(a._sharedFile(SONG_A, true)) > 0, 'back at A: its cover handed over', slot.calls.join());
        // a title corrected within 2 s (the artist comes a moment later) is not a skip
        const fix = new ART.FastStart(make(), () => fakeSlot(true), logger());
        const q = [fix.tick(SONG_A).dir, fix.tick(SONG_B).dir, fix.tick({ title: SONG_B.title, artist: 'Dave, Other', album: '' }).dir, fix.tick(SONG_A).dir];
        check(q.join() === '1,1,1,-1', 'directions: a corrected artist keeps the direction, back still -1', q.join());
    }
    // the shared file vanishing: before the copy (kept file gone), and after it was handed over (the tool refuses)
    {
        const a = make(), slot = fakeSlot(true), log = logger(), fast = new ART.FastStart(a, () => slot, log);
        keep(a, SONG_A, JPG_A, '.car');
        const f = fast.tick(SONG_A); fs.unlinkSync(kept(a, SONG_A));        // gone between the look and the copy
        await wait(120);
        let g = fast.tick(SONG_A);
        check(slot.calls.length === 0 && g.defer, 'vanished before the copy: nothing handed over (waits a moment at most)');
        await wait(250); g = fast.tick(SONG_A);
        check(!g.defer, 'vanished before the copy: then the usual lookup');
        const b = make(), slot2 = fakeSlot(true), log2 = logger(), fast2 = new ART.FastStart(b, () => slot2, log2);
        share(b, SONG_A, JPG_A);
        fast2.tick(SONG_A);
        slot2.sent = null;                                                  // the tool refused the file: slot.refused()
        const h = fast2.tick(SONG_A);
        check(!h.defer && slot2.calls.length === 1 && log2.lines.some((l) => /did not take the cover file/.test(l)), 'refused by the tool: our own decode at once, no second try');
        // the tool says no at once
        const c = make(), slot3 = fakeSlot(true); slot3.refuse = true; const fast3 = new ART.FastStart(c, () => slot3, logger());
        share(c, SONG_A, JPG_A);
        const k = fast3.tick(SONG_A);
        check(!k.defer, 'the widget not ready (showCarCover false): the usual path');
    }
    // C. Car Lyrics' prefetch shares a trusted kept cover ahead; never the car's folder; SHARED_MAX; nothing big
    {
        const lyr = make({ trustReady: true });
        keep(lyr, SONG_B, JPG_B, '.car');
        fs.writeFileSync(lyr.d.car + 'cover_1.jpg', JPG_A);                  // the car's folder holds another picture: must never be read
        const readdir0 = fs.readdirSync; let looked = 0;
        fs.readdirSync = function (p) { if (String(p).indexOf(lyr.d.car) === 0) looked++; return readdir0.apply(fs, arguments); };
        lyr.prefetch(SONG_B);
        await wait(300);
        const out = lyr._sharedFile(SONG_B, true);
        check(exists(out) && fs.readFileSync(out).equals(JPG_B), 'C: the next song\'s trusted kept cover is shared before the skip');
        check(looked === 0, 'C: the car\'s folder was not read by the prefetch', looked + '');
        // already in the cache (a second prefetch), the shared copy gone: put again, at most every 30 s
        fs.unlinkSync(out); lyr.prefetch(SONG_B); await wait(100);
        check(!exists(out), 'C: not again within 30 s');
        lyr.cache.get(keyOf(SONG_B)).sharedAt = Date.now() - 31000; lyr.prefetch(SONG_B); await wait(100);
        check(exists(out), 'C: a ready entry whose copy went is shared again later');
        fs.readdirSync = readdir0;
        // no mark: not shared
        const un = make({ trustReady: true }); keep(un, SONG_A, JPG_A);
        un.prefetch(SONG_A); await wait(300);
        check(!exists(un._sharedFile(SONG_A, true)), 'C: an unmarked kept cover is not shared');
        // too big for /tmp (RAM)
        const big = make({ trustReady: true }); keep(big, SONG_A, Buffer.concat([JPG_A, Buffer.alloc(2.1e6)]), '.car');
        big.prefetch(SONG_A); await wait(200);
        check(!exists(big._sharedFile(SONG_A, true)), 'C: a kept cover over 2 MB is not copied');
        // SHARED_MAX: 45 songs, at most 40 files stay
        const many = make({ trustReady: true });
        for (let i = 0; i < 45; i++) { const t = { title: 'Song ' + i, artist: 'Artist', album: 'x' }; keep(many, t, JPG_A, '.car'); many._shareKept(t, kept(many, t)); await wait(15); }
        await wait(200);
        const n = fs.readdirSync(many.d.shared).filter((x) => /\.car\.jpg$/.test(x)).length;
        check(n <= 40 && n >= 38, 'C: SHARED_MAX: at most 40 shared files', n + '');
    }
    // D. the same unchanged car file is decoded once; a rewrite with the same picture is no new cover
    {
        const cd = '/tmp/mediaramdisk_fast' + process.pid + '/'; fs.mkdirSync(cd);
        const a = make({ carDir: cd }), file = cd + 'cover_1.jpg', named = Object.assign({ cover: file }, SONG_A);
        fs.writeFileSync(file, JPG_A);
        let e = null; for (let i = 0; i < 100 && !(e = a.get(named)).cover; i++) await wait(20);
        check(e.src === 'car' && a.decodes === 1, 'D: the car\'s file decoded once', a.decodes + '');
        const ver = e.ver;
        // the entry lost and looked for again (the loop of a wait, a name flip): the same file, mtime and size: no decode
        await wait(100); ['', '.car', '.album'].forEach((m) => { try { fs.unlinkSync(kept(a, SONG_A) + m); } catch (x) { /* */ } });      // (only the car's file is decoded now)
        a.cache.delete(keyOf(SONG_A)); a.busy.clear(); a._carHash = null; a.lastCar = null;
        for (let i = 0; i < 100 && !(e = a.get(named)).cover; i++) await wait(20);
        check(a.decodes === 1, 'D: the same unchanged file again: not decoded again', a.decodes + '');
        // the car rewrites it (a new time, the same picture): the entry stays, no new version
        const e1 = a.cache.get(keyOf(SONG_A));
        fs.writeFileSync(file, JPG_A); const t = new Date(Date.now() + 5000); fs.utimesSync(file, t, t);
        await wait(1100); for (let i = 0; i < 40; i++) { a.get(named); await wait(25); }
        const e2 = a.cache.get(keyOf(SONG_A));
        check(e2 === e1 && e2.ver === e1.ver, 'D: the file rewritten with the same picture: the same cover entry, no new version', 'ver ' + e1.ver + ' -> ' + e2.ver);
        check(e2.carMtime === t.getTime() || Math.abs(e2.carMtime - t.getTime()) < 1000, 'D: the file\'s new time noted (not read every second)');
        // another picture in the file: replaced, as before
        fs.writeFileSync(file, JPG_B); const t2 = new Date(Date.now() + 10000); fs.utimesSync(file, t2, t2);
        await wait(1100); for (let i = 0; i < 60; i++) { a.get(named); await wait(25); }
        const e3 = a.cache.get(keyOf(SONG_A));
        check(e3 !== e1 && !ART.sameLook(e3.look, e1.look), 'D: another picture in the file: the entry is replaced (protection kept)');
        fs.readdirSync(cd).forEach((n) => fs.unlinkSync(cd + n)); fs.rmdirSync(cd);
    }
    // D. a song skipped past is never handed the next song's picture (the old lookup stops at the change, though the decode waits)
    {
        const a = make(), slot = fakeSlot(true), fast = new ART.FastStart(a, () => slot, logger());
        share(a, SONG_A, JPG_A);
        a.get(SONG_A);                                              // the lookup of A is on (the car's folder watched)
        fast.tick(SONG_B);                                          // skip to B: no decode of B yet (nothing shared for it)
        check(a.want.k === keyOf(SONG_B), 'skip: the song is noted at once, before any decode');
        fs.writeFileSync(a.d.car + 'cover_2.jpg', JPG_B);           // the car writes B's picture
        await wait(700);
        check(!exists(kept(a, SONG_A)) && !(a.cache.get(keyOf(SONG_A)) && a.cache.get(keyOf(SONG_A)).src === 'car' && ART.sameLook(a.cache.get(keyOf(SONG_A)).look, a.fromJpeg(JPG_B).look)), 'skip: A never took B\'s file');
    }
    if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all passed');
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
