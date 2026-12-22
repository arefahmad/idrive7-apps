'use strict';
// Plain-Node tests for Car Lyrics' track finder and lyrics parsing (not installed on the car).
//   node test/carlyrics.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const APP = path.join(__dirname, '..', 'apps', 'aref_carlyrics');
const NP = require(path.join(APP, 'car', 'nowplaying.js'));
const L = require(path.join(APP, 'stage', 'lyrics.js'));
// app modules require each other as './name' (installed side by side on the car)
const Module = require('module');
const resolve0 = Module._resolveFilename;
const FLAT = { './lyrics': path.join(APP, 'stage', 'lyrics.js'), './jpeg_decoder': path.join(APP, 'vendor', 'jpeg_decoder.js') };
Module._resolveFilename = function (req) { return FLAT[req] || resolve0.apply(this, arguments); };
const ART = require(path.join(APP, 'art', 'artwork.js'));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);

test('a struct with title, artist, album and duration (s)', () => {
    const t = NP.trackIn('nowPlayingInfo', { songTitle: 'Blinding Lights', artistName: 'The Weeknd', albumTitle: 'After Hours', duration: 200 });
    assert.strictEqual(t.title, 'Blinding Lights');
    assert.strictEqual(t.artist, 'The Weeknd');
    assert.strictEqual(t.album, 'After Hours');
    assert.strictEqual(t.duration, 200000);
});

test('nested metadata, duration in ms, position in ms', () => {
    const t = NP.trackIn('mediaInfo', { meta: { title: 'Song', artist: 'Artist' }, playback: { totalDuration: 215000, position: 12000 } });
    assert.strictEqual(t.title, 'Song');
    assert.strictEqual(t.duration, 215000);
    assert.strictEqual(t.position, 12000);
});

test('a plain string field named like a title', () => {
    const t = NP.trackIn('currentTitle', 'Only Title');
    assert.strictEqual(t.title, 'Only Title');
    assert.strictEqual(t.artist, '');
});

test('album and station names are not titles', () => {
    assert.strictEqual(NP.trackIn('x', { albumTitle: 'An Album', stationName: 'WXYZ' }), null);
    assert.strictEqual(NP.trackIn('appTitle', 'CarPlay'), null);
});

test('instances from arrays, objects and strings', () => {
    assert.deepStrictEqual(NP.instancesOf({ instances: ['A', 'B'] }, ['A']), ['A', 'B']);
    assert.deepStrictEqual(NP.instancesOf({ instances: { X: 1 } }, ['Y']), ['X', 'Y']);
    assert.deepStrictEqual(NP.instancesOf({ instances: '*' }, ['CarPlayManagerInst1']), ['CarPlayManagerInst1']);
    assert.deepStrictEqual(NP.fieldsOf({ fields: { a: {}, b: {} } }), ['a', 'b']);
});

test('NowPlaying picks the best track among every field and follows a position field', async () => {
    const signals = {
        loadConfig: () => ({ instances: ['Inst1'], fields: { appState: {}, nowPlaying: {}, playbackPosition: {} } }),
        watch: async (iface, inst, handlers) => {
            handlers.appState({ title: 'CarPlay' });          // not a song: "title" alone, no artist
            handlers.nowPlaying({ title: 'Levitating', artist: 'Dua Lipa', duration: 203 });
            handlers.playbackPosition(42);
            return { available: true, error: null };
        },
    };
    const log = { info() {}, warn() {}, error() {} };
    const np = new NP.NowPlaying(signals, log, [{ iface: 'de.bmw.x.CarPlayManager', instances: [] }]);
    await np.start();
    const t = np.track();
    assert.strictEqual(t.title, 'Levitating');
    assert.strictEqual(t.artist, 'Dua Lipa');
    assert.strictEqual(t.duration, 203000);
    assert.strictEqual(t.position, 42000);
    assert.ok(np.values().length >= 3);
    np.stop();
});

test('the catalog search finds media interfaces first', () => {
    const f = path.join(os.tmpdir(), 'carlyrics-catalog.json');
    fs.writeFileSync(f, JSON.stringify({ interfaces: {
        'de.bmw.infotainment.vehicle.Vehicle2': { attributes: { statusCarSpeed2: {} } },
        'de.bmw.infotainment.hmi.Something': { attributes: { windowTitle: {} } },
        'de.bmw.infotainment.a4a.carplay.CarPlayManager': { attributes: { nowPlayingMetadata: {}, artistName: {} } },
    } }));
    const r = NP.scanCatalog(f);
    assert.strictEqual(r.error, '');
    assert.strictEqual(r.total, 3);
    assert.strictEqual(r.hits[0].iface, 'de.bmw.infotainment.a4a.carplay.CarPlayManager');
    assert.ok(r.hits.length === 2);
    assert.ok(NP.scanCatalog('/nonexistent').error);
});

test('positions in seconds or ms against the duration', () => {
    assert.strictEqual(NP.posMs(42, 203000), 42000);
    assert.strictEqual(NP.posMs(150000, 203000), 150000);
    assert.strictEqual(NP.trackIn('x', { title: 'A', artist: 'B', duration: 200, position: 30 }).position, 30000);
});

test('BMW-style metadata lists, item time, and previous/next items skipped', async () => {
    const t = NP.trackIn('currentItemMetadata', [{ type: 'TITLE', value: 'Real Song' }, { type: 'ARTIST', value: 'Real Artist' }, { type: 'ALBUM', value: 'LP' }]);
    assert.strictEqual(t.title, 'Real Song');
    assert.strictEqual(t.artist, 'Real Artist');
    assert.strictEqual(t.album, 'LP');
    const signals = {
        loadConfig: () => ({ instances: ['AndroidAutoProjected', 'CarPlayProjected'], fields: { nextItemMetadata: {}, currentItemMetadata: {}, currentItemTime: {} } }),
        watch: async (iface, inst, h) => {
            if (inst === 'CarPlayProjected') {
                h.nextItemMetadata([{ type: 'TITLE', value: 'Next One' }, { type: 'ARTIST', value: 'Someone' }]);
                h.currentItemMetadata([{ type: 'TITLE', value: 'Now Song' }, { type: 'ARTIST', value: 'Now Artist' }]);
                h.currentItemTime({ elapsed: 30, total: 200 });
            }
            return { available: true };
        },
    };
    const np = new NP.NowPlaying(signals, { info() {}, warn() {}, error() {} }, [{ iface: 'x.MediaPlayer', instances: [] }]);
    await np.start();
    const tr = np.track();
    np.stop();
    assert.strictEqual(tr.title, 'Now Song');
    assert.strictEqual(tr.position, 30000);
    assert.strictEqual(tr.duration, 200000);
    assert.deepStrictEqual(NP.instancesOf({ instances: ['Usb1', 'AndroidAutoProjected', 'Bluetooth1', 'CarPlayProjected'] }), ['AndroidAutoProjected', 'CarPlayProjected', 'Bluetooth1', 'Usb1']);
});

test('CarPlayMedia metadata as a real iDrive 7 sends it (key, value.stringValue)', async () => {
    const meta = [
        { key: 'GENRE', value: { stringValue: 'R&B/Soul' } },
        { key: 'ARTIST', value: { stringValue: 'The Weeknd' } },
        { key: 'ALBUM', value: { stringValue: 'Trilogy' } },
        { key: 'TITLE', value: { stringValue: 'The Party & The After Party' } },
        { key: 'COVER_FILE', value: { stringValue: '' } },
    ];
    const signals = {
        loadConfig: () => ({ instances: ['AndroidAutoProjected', 'CarPlayMedia'], fields: { currentItemMetadata: {}, currentItemTime: {}, playerState: {} } }),
        watch: async (iface, inst, h) => {
            if (inst === 'CarPlayMedia') {
                h.currentItemMetadata(meta);
                h.currentItemTime({ elapsed: 74237, total: 459707 });
                h.playerState('PLAYER_STATE_PLAY');
            }
            return { available: true };
        },
    };
    const np = new NP.NowPlaying(signals, { info() {}, warn() {}, error() {} }, [{ iface: 'x.MediaPlayer', instances: [] }]);
    await np.start();
    const tr = np.track();
    np.stop();
    assert.strictEqual(tr.title, 'The Party & The After Party');
    assert.strictEqual(tr.artist, 'The Weeknd');
    assert.strictEqual(tr.album, 'Trilogy');
    assert.strictEqual(tr.duration, 459707);
    assert.strictEqual(tr.position, 74237);
});

test('the time in the song is currentItemTime.elapsed, never currentItemPosition (a place in the playlist)', async () => {
    const meta = [{ key: 'TITLE', value: { stringValue: 'Song' } }, { key: 'ARTIST', value: { stringValue: 'Artist' } }];
    let h = null;
    const signals = {
        loadConfig: () => ({ instances: ['CarPlayMedia'], fields: { currentItemPosition: {}, currentItemMetadata: {}, currentItemTime: {}, playerState: {}, playbackSpeed: {} } }),
        watch: async (iface, inst, handlers) => { h = handlers; return { available: true }; },
    };
    const np = new NP.NowPlaying(signals, { info() {}, warn() {}, error() {} }, [{ iface: 'x.MediaPlayer', instances: [] }]);
    await np.start();
    np.stop();
    // the order the car sent them in: the list place first
    h.currentItemPosition({ position: 0, totalNumber: 0 });
    h.currentItemMetadata(meta);
    h.currentItemTime({ elapsed: 89258, total: 459707 });
    h.playerState('PLAYER_STATE_PLAY');
    h.playbackSpeed(1000);
    let t = np.track();
    assert.strictEqual(t.position, 89258);
    assert.strictEqual(t.duration, 459707);
    assert.strictEqual(t.playing, true);
    h.playerState('PLAYER_STATE_PAUSE');
    t = np.track();
    assert.strictEqual(t.playing, false);
    // the generic finder (a source without MediaPlayer's fields) skips list places too
    const np2 = new NP.NowPlaying(signals, { info() {}, warn() {}, error() {} }, []);
    np2._put('x.Other', '1', 'nowPlaying', { title: 'A', artist: 'B' });
    np2._put('x.Other', '1', 'currentItemPosition', { position: 3, totalNumber: 9 });
    np2._put('x.Other', '1', 'trackTime', { elapsed: 42000, total: 200000 });
    assert.strictEqual(np2.track().position, 42000);
});

test('a playing source wins over a stopped one with older metadata', async () => {
    const np = new NP.NowPlaying({}, { info() {}, warn() {}, error() {} }, []);
    np._put('x.MediaPlayer', 'Usb1', 'currentItemMetadata', [{ key: 'TITLE', value: { stringValue: 'Old USB song' } }]);
    np._put('x.MediaPlayer', 'Usb1', 'playerState', 'PLAYER_STATE_STOP');
    np._put('x.MediaPlayer', 'CarPlayMedia', 'currentItemMetadata', [{ key: 'TITLE', value: { stringValue: 'Now' } }]);
    np._put('x.MediaPlayer', 'CarPlayMedia', 'playerState', 'PLAYER_STATE_PLAY');
    assert.strictEqual(np.track().title, 'Now');
});

test('artwork: the right iTunes result, its 600 px link, and a cover and backdrop from a JPEG', () => {
    const results = [
        { trackName: 'Money Longer (Remix)', artistName: 'Someone Else', artworkUrl100: 'https://x/a/100x100bb.jpg' },
        { trackName: 'Money Longer', artistName: 'Lil Uzi Vert', collectionName: 'Lil Uzi Vert vs. the World', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/ab/source/100x100bb.jpg' },
    ];
    const best = ART.pick(results, { title: 'Money Longer', artist: 'Lil Uzi Vert' });
    assert.strictEqual(best.artistName, 'Lil Uzi Vert');
    assert.strictEqual(ART.sized(best.artworkUrl100, 600), 'https://is1-ssl.mzstatic.com/image/thumb/Music/v4/ab/source/600x600bb.jpg');
    assert.strictEqual(ART.pick(results, { title: 'Other Song', artist: 'Nobody Here' }), null);
    const a = new ART.Artwork(null, { info() {}, warn() {} });
    const e = a.fromJpeg(fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')));
    assert.strictEqual(e.state, 'ready');
    assert.strictEqual(e.cover.length, ART.ART_PX * ART.ART_PX * 4);
    assert.strictEqual(e.blur.length, ART.BG_W * ART.BG_H * 4);
    assert.strictEqual(e.cover[3], 0);                                   // a rounded corner is see-through
    const mid = (ART.ART_PX / 2 * ART.ART_PX + ART.ART_PX / 2) * 4;
    assert.strictEqual(e.cover[mid + 3], 255);
    // the backdrop is dark enough for white text, and blue on the left, red on the right as the cover
    const L0 = (ART.BG_H / 2 * ART.BG_W + 4) * 4, R0 = (ART.BG_H / 2 * ART.BG_W + ART.BG_W - 5) * 4;
    assert.ok(e.blur[L0 + 2] > e.blur[L0] && e.blur[R0] > e.blur[R0 + 2]);
    assert.ok(Math.max(e.blur[L0 + 2], e.blur[R0]) < 200);
});

test('artwork lookup goes through iTunes and caches the result', async () => {
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')), calls = [];
    const request = (m, host, p) => {
        calls.push(host + p);
        if (host === 'itunes.apple.com') return Promise.resolve({ status: 200, body: Buffer.from(JSON.stringify({ results: [{ trackName: 'Night Drive', artistName: 'Sample Artist', artworkUrl100: 'https://is1-ssl.mzstatic.com/image/x/100x100bb.jpg' }] })) });
        return Promise.resolve({ status: 200, body: jpg });
    };
    const a = new ART.Artwork(request, { info() {}, warn() {} });
    // the first song starts at once; a fast skip after it waits until it stays current
    a.get({ title: 'Skipped', artist: 'Someone' });
    assert.strictEqual(a.get({ title: 'Night Drive', artist: 'Sample Artist' }).state, 'loading');
    assert.ok(!calls.some((c) => c.indexOf('Night%20Drive') >= 0));
    await new Promise((r) => setTimeout(r, 350));
    a.get({ title: 'Night Drive', artist: 'Sample Artist' });
    await new Promise((r) => setTimeout(r, 200));
    const e = a.get({ title: 'Night Drive', artist: 'Sample Artist' });
    assert.strictEqual(e.state, 'ready');
    assert.ok(e.ver >= 1);
    assert.ok(calls.indexOf('itunes.apple.com/search?term=Night%20Drive%20Sample%20Artist&media=music&entity=song&limit=10') >= 0);
    // (the picture is asked for at the app's own cover size, ART_PX, not Apple's 600: Nov 27)
    assert.ok(calls.indexOf('is1-ssl.mzstatic.com/image/x/' + ART.ART_PX + 'x' + ART.ART_PX + 'bb.jpg') >= 0, calls.join(' '));
});

test('artwork disk cache: a song played again shows offline', async () => {
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'covers-'));
    const online = (m, host) => Promise.resolve(host === 'itunes.apple.com'
        ? { status: 200, body: Buffer.from(JSON.stringify({ results: [{ trackName: 'Night Drive', artistName: 'Sample Artist', artworkUrl100: 'https://x/100x100bb.jpg' }] })) }
        : { status: 200, body: jpg });
    const t = { title: 'Night Drive', artist: 'Sample Artist' }, log = { info() {}, warn() {} };
    const a = new ART.Artwork(online, log, undefined, { px: 300, blur: false, dir: dir });
    a.get(t); await new Promise((r) => setTimeout(r, 750)); a.get(t); await new Promise((r) => setTimeout(r, 200));
    const e = a.get(t);
    assert.strictEqual(e.state, 'ready'); assert.strictEqual(e.n, 300); assert.ok(!e.blur);
    // the JPEG, and its decoded pixels beside it (.rgba.z, kept since Nov 28)
    assert.strictEqual(fs.readdirSync(dir).filter((f) => /\.jpg$/.test(f)).length, 1, fs.readdirSync(dir).join(' '));
    const b = new ART.Artwork(() => Promise.reject(new Error('offline')), log, undefined, { px: 300, blur: false, dir: dir });
    b.get(t); await new Promise((r) => setTimeout(r, 200));
    assert.strictEqual(b.get(t).state, 'ready');          // no wait and no network: from disk
});

test('artwork from the car itself: its own cover file, no internet', async () => {
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_7.jpg';
    fs.writeFileSync(file, jpg);
    let net = 0;
    const a = new ART.Artwork(() => { net++; return Promise.reject(new Error('offline')); }, { info() {}, warn() {} }, undefined, { px: 300, blur: false });
    const t = { title: 'Night Drive', artist: 'Sample Artist', cover: file };
    a.get(t); await new Promise((r) => setTimeout(r, 200));
    const e = a.get(t);
    assert.strictEqual(e.state, 'ready'); assert.strictEqual(e.n, 300); assert.strictEqual(net, 0);
});

test('artwork: the car\'s own cover replaces an iTunes one that is another picture', async () => {
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')), other = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_3.jpg';
    const online = (m, host) => Promise.resolve(host === 'itunes.apple.com'
        ? { status: 200, body: Buffer.from(JSON.stringify({ results: [{ trackName: 'Do Re Mi', artistName: 'blackbear', collectionName: 'Other', artworkUrl100: 'https://x/100x100bb.jpg' }] })) }
        : { status: 200, body: jpg });
    const a = new ART.Artwork(online, { info() {}, warn() {} }, undefined, { px: 300, blur: false });
    const t = { title: 'Do Re Mi', artist: 'blackbear', album: 'digital druglord' };
    a.get(t); await new Promise((r) => setTimeout(r, 300));
    const e1 = a.get(t);
    assert.strictEqual(e1.state, 'ready'); assert.strictEqual(e1.src, 'itunes');
    fs.writeFileSync(file, other);
    // (as the app: asked for every frame)
    for (let k = 0; k < 60; k++) { a.get(Object.assign({ cover: file }, t)); await new Promise((r) => setTimeout(r, 16)); }
    const e2 = a.get(Object.assign({ cover: file }, t));
    assert.strictEqual(e2.src, 'car'); assert.ok(e2.ver > e1.ver);
});

test('artwork: the car\'s own cover being the picture already shown changes nothing on screen', async () => {
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_3.jpg';
    const online = (m, host) => Promise.resolve(host === 'itunes.apple.com'
        ? { status: 200, body: Buffer.from(JSON.stringify({ results: [{ trackName: 'Do Re Mi', artistName: 'blackbear', collectionName: 'Other', artworkUrl100: 'https://x/100x100bb.jpg' }] })) }
        : { status: 200, body: jpg });
    const a = new ART.Artwork(online, { info() {}, warn() {} }, undefined, { px: 300, blur: false });
    const t = { title: 'Do Re Mi', artist: 'blackbear', album: 'digital druglord' };
    a.get(t); await new Promise((r) => setTimeout(r, 300));
    const e1 = a.get(t);
    assert.strictEqual(e1.state, 'ready'); assert.strictEqual(e1.src, 'itunes');
    fs.writeFileSync(file, jpg);
    // (as the app: asked for every frame)
    for (let k = 0; k < 60; k++) { a.get(Object.assign({ cover: file }, t)); await new Promise((r) => setTimeout(r, 16)); }
    const e2 = a.get(Object.assign({ cover: file }, t));
    assert.strictEqual(e2.src, 'itunes'); assert.strictEqual(e2.ver, e1.ver); assert.strictEqual(e2.fromCar, true);
});

test('artwork: the car rewrites its file after the other app shared it: the new picture, once', async () => {
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')), other = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-')), shared = fs.mkdtempSync(path.join(require('os').tmpdir(), 'shared-')), file = dir + '/cover_MGU_MediaEngineWifi_5.jpg';
    let decodes = 0; const log = { info(m) { if (/^artwork timing/.test(m)) decodes++; }, warn() {} };
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), log, undefined, { px: 300, blur: false, shared: shared });
    const t = { title: 'Gilded Lily', artist: 'Cults', album: 'Offering', cover: file };
    fs.writeFileSync(a._sharedFile(t, true), other); await new Promise((r) => setTimeout(r, 300));
    fs.writeFileSync(file, jpg);
    for (let k = 0; k < 150; k++) { a.get(t); await new Promise((r) => setTimeout(r, 16)); }
    assert.ok(ART.sameLook(a.get(t).look, a.fromJpeg(jpg).look), 'the car\'s own picture'); assert.ok(decodes <= 4, decodes + ' decodes');
});

test('artwork: a song after one whose cover was on the disk never takes that song\'s car file', async () => {
    const A = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg')), B = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg')), os = require('os');
    for (const named of [true, false]) for (const gap of [2500, 500]) {                  // the car names its files, or not; a normal skip and a fast one
        const ram = fs.mkdtempSync(path.join(os.tmpdir(), 'mediaramdisk-')), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'covers-'));
        const a = new ART.Artwork(() => Promise.reject(new Error('offline')), { info() {}, warn() {} }, undefined, { px: 300, blur: false, dir: dir, trustReady: true });
        const one = { title: 'Carry Your Throne', artist: 'Jon Bellion', album: 'The Definition' }, two = { title: 'Oceans', artist: 'Seafret', album: 'Tell Me' };
        const f = a._file(ART.Artwork.key(one)); fs.writeFileSync(f, A); fs.writeFileSync(f + '.album', '');       // the first song's cover is kept
        const f1 = ram + '/cover_MGU_MediaEngineWifi_44.jpg', f2 = ram + '/cover_MGU_MediaEngineWifi_45.jpg', say1 = named ? { cover: f1 } : {}, say2 = { cover: f2 };
        const ask = async (t, ms) => { const end = Date.now() + ms; let e; do { e = a.get(t); await new Promise((r) => setTimeout(r, 16)); } while (Date.now() < end); return e; };
        await ask(Object.assign({}, one, say1), 100); fs.writeFileSync(f1, A); await ask(Object.assign({}, one, say1), gap);
        const early = await ask(Object.assign({}, two, say2), 1500);
        assert.ok(early.state !== 'ready', 'nothing taken while the car has not written it (named ' + named + ', ' + gap + ' ms)');
        fs.writeFileSync(f2, B); const e = await ask(Object.assign({}, two, say2), 900);
        assert.ok(e.state === 'ready' && ART.sameLook(e.look, a.fromJpeg(B).look), 'then its own');
        assert.ok(fs.readFileSync(a._file(ART.Artwork.key(two))).equals(B), '... and that one kept');
    }
});

test('artwork: WebAssembly and the plain JS make the same cover', async () => {
    const PX = require('../apps/aref_carlyrics/art/px.js'), J = require('../apps/aref_carlyrics/vendor/jpeg_decoder.js');
    await PX.load(); assert.ok(PX.ready());
    ['cover.jpg', 'cover_demo.jpg'].forEach((f) => {
        const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', f)), w = PX.cover(jpg, 300, 0), d = J(jpg, { useTArray: true });
        const j = ART.squareResample(d.data, d.width, d.height, 300, 0).px;
        const a = ART.lookOf(w.px, 300), b = ART.lookOf(j, 300);
        let m = 0; for (let i = 0; i < 192; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
        assert.ok(m < 6, f + ': largest gap ' + m.toFixed(1));
    });
});

test('artwork: offline, a title that flips between two names for one song still gets the car\'s picture', async () => {
    // Dec 20, ETA Bar offline: "@ my worst" (HMI) / "Please Don't Go" (CarPlay), both Joel Adams, each flip a new song;
    // the file the other name took was refused for minutes: no cover. Another artist's song still never takes it.
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_9.jpg';
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), { info() {}, warn() {} }, undefined, { px: 300, blur: false });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    fs.writeFileSync(file, jpg);
    const A = { title: 'Please Don\'t Go', artist: 'Joel Adams', album: 'Please Don\'t Go - Single', cover: file };
    a.get(A); await wait(400);
    assert.strictEqual(a.get(A).src, 'car', 'the first name gets the car\'s picture');
    const B = { title: '@ my worst', artist: 'Joel Adams', album: 'misery lake - EP', cover: file };   // (the file not rewritten)
    a.get(B); await wait(200);
    assert.notStrictEqual((a.get(B) || {}).src, 'car', 'not taken at once: the car may still write a new picture');
    // (Dec 21: the same bytes on another album wait STALE_SAME_MS, 6 s, for a new picture; then taken, not kept)
    for (let k = 0; k < 90 && (a.get(B) || {}).src !== 'car'; k++) await wait(100);
    assert.strictEqual(a.get(B).src, 'car', 'the same artist, nothing newer came: the car\'s picture after the wait');
    const C = { title: 'Other Song', artist: 'Someone Else', album: 'Elsewhere', cover: file };
    a.get(C); await wait(3200);
    assert.notStrictEqual((a.get(C) || {}).src, 'car', 'another artist never takes the last song\'s picture');
    for (let k = 0; k < 50; k++) await wait(100);
    assert.notStrictEqual((a.get(C) || {}).src, 'car', '... not even after the wait');
});

test('artwork: the two apps share covers: whoever gets the picture first, the other takes it at once', async () => {
    // Dec 20, Aref: Car Lyrics and ETA Bar's widget showed a song's cover at different times, either one first
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const shared = fs.mkdtempSync(path.join(require('os').tmpdir(), 'aref_covers-'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_4.jpg';
    const offline = () => Promise.reject(new Error('offline'));
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const quiet = { info() {}, warn() {} };
    const lyr = new ART.Artwork(offline, quiet, undefined, { px: 300, blur: false, shared: shared });
    const eta = new ART.Artwork(offline, quiet, undefined, { px: 300, blur: false, shared: shared });
    // Car Lyrics reads the car's file for the song; ETA Bar's view of the car's folder has nothing for it (its file
    // already taken, a name that doesn't exist yet: the cases where it waited or gave up)
    fs.writeFileSync(file, jpg);
    const S = { title: 'Night Drive', artist: 'Sample Artist', album: 'Demo Tapes', cover: file };
    lyr.get(S); await wait(400);
    assert.strictEqual(lyr.get(S).src, 'car', 'the first app has the car\'s picture');
    const old = (Date.now() - 60000) / 1000; fs.utimesSync(file, old, old);      // (to the other app: an old file, the last song's)
    const S2 = Object.assign({}, S, { album: 'Demo Tapes (Deluxe)', cover: '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_99.jpg' });
    const t0 = Date.now();
    eta.get(S2); let e;
    for (let k = 0; k < 30 && !(e && e.state === 'ready'); k++) { await wait(50); e = eta.get(S2); }
    assert.strictEqual(e && e.src, 'car', 'the other app takes it from the shared folder');
    assert.ok(Date.now() - t0 < 1000, 'at once, not after the ~2.4 s wait (' + (Date.now() - t0) + ' ms)');
    // iTunes: one app online finds it, the other (offline) takes that picture
    const online = (m, host) => Promise.resolve(host === 'itunes.apple.com'
        ? { status: 200, body: Buffer.from(JSON.stringify({ results: [{ trackName: 'Morning Light', artistName: 'Sample Artist', collectionName: 'Demo', artworkUrl100: 'https://x/100x100bb.jpg' }] })) }
        : { status: 200, body: jpg });
    const on = new ART.Artwork(online, quiet, undefined, { px: 300, blur: false, shared: shared });
    const off = new ART.Artwork(offline, quiet, undefined, { px: 300, blur: false, shared: shared });
    const M = { title: 'Morning Light', artist: 'Sample Artist', album: 'Demo' };
    on.get(M); await wait(400);
    assert.strictEqual(on.get(M).src, 'itunes');
    off.get(M); await wait(400);
    assert.strictEqual((off.get(M) || {}).state, 'ready', 'offline, the other app\'s iTunes picture');
    const names = fs.readdirSync(shared);
    assert.ok(names.every((n) => /^[0-9a-f]{16}(\.car)?\.jpg$/.test(n)), 'only finished copies in the shared folder: ' + names.join(' '));
});

test('artwork: the last song\'s picture (the same bytes, a fresh file time) is never taken, nor kept, for a new album', async () => {
    // Dec 21, Aref: going to a song without lyrics the cover sometimes stayed the last song's (and stayed on later plays)
    const jpgA = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const jpgB = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const keep = fs.mkdtempSync(path.join(require('os').tmpdir(), 'covers-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_5.jpg';
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), { info() {}, warn() {} }, undefined, { px: 300, blur: false, dir: keep });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    fs.writeFileSync(file, jpgA);
    const A = { title: 'Faces', artist: 'Young Thug', album: 'Punk', cover: file };
    a.get(A); await wait(500);
    assert.strictEqual(a.get(A).src, 'car');
    await wait(300);
    const B = { title: 'Thoughts', artist: '808Tie', album: 'Thoughts - Single', cover: file };
    fs.writeFileSync(file, jpgA);                       // the car touched its file again, the same picture
    a.get(B); await wait(2900);
    const b1 = a.get(B) || {};
    assert.notStrictEqual(b1.src, 'car', 'the last song\'s picture is not this song\'s');
    assert.ok(!fs.readdirSync(keep).some((n) => n.endsWith('.car') && fs.readFileSync(path.join(keep, n.slice(0, -4))).equals(jpgA) && n !== a._file(Artwork_key(A)).split('/').pop() + '.car'), 'and not kept as this song\'s');
    fs.writeFileSync(file, jpgB);                       // now the car writes this song's
    for (let k = 0; k < 40 && (a.get(B) || {}).src !== 'car'; k++) await wait(100);
    assert.strictEqual((a.get(B) || {}).src, 'car', 'the car\'s new picture is taken');
});
const Artwork_key = (t) => ART.Artwork.key(t);

test('artwork: iTunes never gives another song\'s cover (an artist match alone isn\'t enough)', async () => {
    const r = (trackName, artistName, collectionName) => ({ trackName, artistName, collectionName, artworkUrl100: 'https://x/100x100bb.jpg' });
    const t = { title: 'Thoughts', artist: '808Tie', album: 'Thoughts - Single' };
    assert.strictEqual(ART.pick([r('Faces', '808Tie', 'Punk')], t), null, 'the same artist, another song: no');
    assert.strictEqual(ART.pick([r('Thoughts', 'Someone Else', 'Other')], t), null, 'the same title, another artist: no');
    assert.ok(ART.pick([r('Faces', '808Tie', 'Punk'), r('Thoughts', '808Tie', 'Thoughts - Single')], t).trackName === 'Thoughts', 'this song: yes');
    assert.ok(ART.pick([r('Thoughts (Remix)', '808Tie', 'X')], t), 'a version of this title by this artist: yes');
});

test('artwork: a kept cover not known to be this album\'s waits for the car\'s own; it changes once, to the car\'s', async () => {
    // Dec 21: the pack's showed first, then the car's replaced it ("changes before/after it flips"), or it stayed on
    // another album's picture
    const jpgA = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const jpgB = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover_demo.jpg'));
    const keep = fs.mkdtempSync(path.join(require('os').tmpdir(), 'covers-'));
    const t = { title: 'Unsteady', artist: 'X Ambassadors', album: 'VHS' };
    const online = (m, host) => Promise.resolve(host === 'itunes.apple.com'
        ? { status: 200, body: Buffer.from(JSON.stringify({ results: [{ trackName: 'Unsteady', artistName: 'X Ambassadors', collectionName: 'Unsteady (Remixes)', artworkUrl100: 'https://x/100x100bb.jpg' }] })) }
        : { status: 200, body: jpgA });
    const seed = new ART.Artwork(online, { info() {}, warn() {} }, undefined, { px: 300, blur: false, dir: keep });
    seed.get(t); await new Promise((r) => setTimeout(r, 800));
    assert.strictEqual(seed.get(t).src, 'itunes');            // kept on disk: another album's picture, not marked
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_6.jpg';
    fs.writeFileSync(file, jpgB);
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), { info() {}, warn() {} }, undefined, { px: 300, blur: false, dir: keep });
    const srcs = [];
    const T = Object.assign({ cover: file }, t);
    for (let k = 0; k < 30; k++) { const e = a.get(T); if (e.state === 'ready' && srcs[srcs.length - 1] !== e.src) srcs.push(e.src); await new Promise((r) => setTimeout(r, 50)); }
    assert.deepStrictEqual(srcs, ['car'], 'the car\'s picture only, never the kept one first: ' + srcs.join(' > '));
});

test('artwork: covers keep coming after songs skipped past while shown natively (ETA Bar)', async () => {
    // Dec 10, Aref: after a couple of skips ETA Bar's music widget showed no covers until the app restarted
    const jpg = fs.readFileSync(path.join(__dirname, 'fixtures', 'cover.jpg'));
    const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'mediaramdisk-'));
    const file = '/tmp/' + path.basename(dir) + '/cover_MGU_MediaEngineWifi_1.jpg';
    const shown = [];
    const a = new ART.Artwork(() => Promise.reject(new Error('offline')), { info() {}, warn() {} }, undefined,
        { px: 300, blur: false, onCarFile: (t) => { shown.push(t.title); return true; } });
    const song = (title) => ({ title: title, artist: 'Sample Artist', album: title + ' (single)', cover: file });
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // (each song its own picture, as on the car: bytes after the JPEG's end make them differ; Dec 21 the same bytes on
    // another album count as the last song's)
    const own = (t) => Buffer.concat([jpg, Buffer.from(t)]);
    for (const title of ['First', 'Second']) { fs.writeFileSync(file, own(title)); a.get(song(title)); await wait(150); }
    fs.writeFileSync(file, own('Third'));
    const stays = song('Third');
    a.get(stays);
    let e = null;
    for (let i = 0; i < 40 && !(e && e.state === 'ready'); i++) { await wait(200); e = a.get(stays); }
    assert.strictEqual(e.state, 'ready');
    assert.strictEqual(e.src, 'car');
    assert.ok(shown.indexOf('Third') >= 0);
    assert.strictEqual(a.busy.size, 0);
});

test('LRC parsing and the line at a time', () => {
    const lines = L.parseLrc('[00:01.00]First\n[00:05.50]Second\n[00:10.00]Third');
    assert.strictEqual(lines.length, 3);
    assert.strictEqual(L.lineAt(lines, 6000), 1);
    assert.strictEqual(L.lineAt(lines, 500), -1);
});

(async () => {
    for (const [name, fn] of tests) {
        try { await fn(); console.log('ok', name); } catch (e) { console.log('FAIL', name, '\n', e.stack); process.exitCode = 1; }
    }
    console.log(process.exitCode ? 'some tests failed' : tests.length + ' tests passed');
})();
