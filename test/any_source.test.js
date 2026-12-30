'use strict';
// The music widget shows whatever plays (Dec 30, Aref: a YouTube video on BMW's widget, ours stayed on the paused Apple Music song). The values are his car's, 23:23 UTC.
const assert = require('assert'), fs = require('fs'), path = require('path'), os = require('os'), Module = require('module'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (q, p, ...a) { const m = { './lyrics': 'apps/aref_carlyrics/stage/lyrics.js', './px': 'apps/aref_carlyrics/art/px.js', './jpeg_decoder': 'apps/aref_carlyrics/vendor/jpeg_decoder.js' }; if (m[q] && fs.existsSync(path.join(R, m[q]))) return path.join(R, m[q]); return orig.call(this, q, p, ...a); };
const NP = require('../apps/aref_carlyrics/car/nowplaying.js');
const log = { info() {}, warn() {}, error() {} }, MP = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', HM = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'anysrc-')) + '/';
let n = 0; const ok = (x, t) => { assert.ok(x, t); n++; console.log('ok   ' + t); }, wait = (ms) => new Promise((r) => setTimeout(r, ms));
const song = (np, state) => { np._put(MP, 'CarPlayMedia', 'currentItemMetadata', [{ key: 'TITLE', value: { stringValue: 'Hurt Me' } }, { key: 'ARTIST', value: { stringValue: 'Juice WRLD' } }, { key: 'ALBUM', value: { stringValue: 'Goodbye & Good Riddance' } }]);
    np._put(MP, 'CarPlayMedia', 'currentItemTime', { elapsed: 77804, total: 122285 }); np._put(MP, 'CarPlayMedia', 'playerState', state); np._put(MP, 'CarPlayMedia', 'playbackSpeed', state === 'PLAYER_STATE_PLAY' ? 1000 : 0); };
const hmi = (np, t, a, b) => np._put(HM, 'HMI_CID', 'mainMenuMetadata', { sink: 'FRONT', firstLineText: t, secondLineText: a, thirdLineText: b });
(async () => {
    const T = 'The Secret Behind China’s Impossibly Cheap Tech';
    let np = new NP.NowPlaying({}, log, [], { any: true, coverDir: dir });
    fs.writeFileSync(dir + 'cover_MGU_MediaEngineWifi_3.jpg', 'song'); song(np, 'PLAYER_STATE_PLAY'); hmi(np, 'Hurt Me', 'Juice WRLD', 'Goodbye & Good Riddance');
    ok(np.track().title === 'Hurt Me' && !np.track().own, 'Apple Music playing: the song');
    hmi(np, 'Teenage Dream', 'Juice WRLD', ''); ok(np.track().title === 'Hurt Me', 'BMW\'s lines behind on a skip: still the song');
    hmi(np, 'Hurt Me', 'Juice WRLD', ''); song(np, 'PLAYER_STATE_PAUSE'); await wait(800); ok(np.track().title === 'Hurt Me', 'paused, nothing else: the song stays');
    hmi(np, T, 'Unknown artist', 'Unknown album'); np._put(HM, 'HMI_CID', 'trackProgress', { elapsed: '10', total: '600', hasProgress: true }); fs.writeFileSync(dir + 'cover_MGU_MediaEngine1_2.jpg', 'video');
    ok(np.track().title === 'Hurt Me', 'a new line has to last a moment'); await wait(750);
    let t = np.track(); ok(t.title === T && t.own && t.artist === '' && t.album === '', 'the video: its title, no "Unknown artist"');
    ok(t.cover === dir + 'cover_MGU_MediaEngine1_2.jpg', 'its picture, not the song\'s'); ok(t.duration === 600000 && t.position === 10000, 'its time');
    np._put(HM, 'HMI_CID', 'trackProgress', { elapsed: '11', total: '600', hasProgress: true }); ok(np.track().playing === true, 'moving on: playing');
    song(np, 'PLAYER_STATE_PLAY'); ok(np.track().title === 'Hurt Me', 'the song played again: it wins at once');
    np = new NP.NowPlaying({}, log, [], { any: true, coverDir: dir }); hmi(np, T, 'Unknown artist', ''); t = np.track(); ok(t && t.title === T && t.cover === dir + 'cover_MGU_MediaEngine1_2.jpg', 'the app started in the middle of a video: at once, with the picture already there');
    np = new NP.NowPlaying({}, log, []); hmi(np, T, 'X', ''); song(np, 'PLAYER_STATE_PAUSE'); ok(np.track().title === 'Hurt Me', 'Car Lyrics (no opts): songs, as before');
    // its picture: the car's file only, no search, nothing kept
    const { Artwork } = require('../apps/aref_carlyrics/art/artwork.js'); await require('../apps/aref_carlyrics/art/px.js').load();
    let asked = 0, given = null; const keep = fs.mkdtempSync(path.join(os.tmpdir(), 'anykeep-'));
    const a = new Artwork(() => { asked++; return Promise.reject(new Error('no')); }, log, undefined, { px: 100, blur: false, dir: keep, onCarFile: (q, f) => { given = f; } });
    const jpg = Buffer.from(fs.readFileSync(path.join(__dirname, 'fixtures', 'thumb_320x180.jpg')));
    const v = dir + 'cover_MGU_MediaEngine1_5.jpg', q = { title: T, artist: '', album: '', own: true };
    ok(a.get(q).state === 'loading', 'no picture yet'); await wait(150); ok(a.get(q).state === 'missing' && asked === 0, 'nothing looked up on iTunes');
    fs.writeFileSync(v, jpg); q.cover = v; for (let i = 0; i < 40 && a.get(q).state !== 'ready'; i++) await wait(50);
    const e = a.get(q); ok(e.state === 'ready' && e.src === 'own' && given === v, 'the car\'s file, once it is there, handed to the cluster too'); ok(e.cover.length === e.n * e.n * 4, 'a square picture from a wide one');
    ok(asked === 0 && !fs.readdirSync(keep).some((x) => /\.(jpg|z)$/.test(x)), 'nothing searched, nothing kept: ' + fs.readdirSync(keep).join());
    console.log(n + ' passed'); process.exit(0);
})().catch((e) => { console.log('FAIL ' + (e && e.stack || e)); process.exit(1); });
