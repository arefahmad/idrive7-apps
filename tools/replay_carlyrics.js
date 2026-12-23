'use strict';
/**
 * replay_carlyrics.js - Car Lyrics on real time through the real recorder and the kit's renderer client (to /dev/null,
 * mgu-render/1: the same picture conversion and messages as the car), fed a song list like a real drive: covers as
 * the car's own fresh cover files, lyrics, time updates; Next every few seconds, a burst of fast skips, Previous.
 * Measures what the driver feels: the app's thread stalls (a 5 ms probe on the monotonic clock), the frame gaps
 * while something moves, and the app's own "artwork timing" lines.
 *
 *   taskset -c 1 node tools/replay_carlyrics.js [--songs 12] [--json out.json]
 * Run it pinned to one core beside a busy loop (tools/replay.sh) for car-like numbers; compare before/after on the
 * same machine and load (Dec 18).
 */
process.env.SCREENS_REALTIME = '1';
const fs = require('fs'), os = require('os'), path = require('path');
const ROOT = path.join(__dirname, '..');
const { harness, stubs } = require('./screens');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const N = Number(arg('songs', 12)), OUT = arg('json', null), SEND_NEXT = process.argv.indexOf('--next') > 0;

// the songs: real titles, real 600 px covers from the homelab's pack
const PACK = '/opt/ai-stack/car_media/pack/covers';
const covers = fs.readdirSync(PACK).filter((f) => /\.jpg$/.test(f)).sort().slice(0, 40).map((f) => path.join(PACK, f));
const titles = ['M.|Anil Emre Daldal', 'Unholy Matrimony|GIVEON', 'Eyes Without A Face|Billy Idol', 'Cowboys and Angels|George Michael',
    'Makrehtosh|Tamer Ashour', 'The Way I Are|Timbaland', 'Her Way|PARTYNEXTDOOR', 'Baby Came Home 2|The Neighbourhood', 'Raya|Amr Diab',
    'White Iverson|Post Malone', 'Summertime Sadness|Lana Del Rey', 'greedy|Tate McRae', 'Delirious|Vistoso Bosses', 'You Found Me|The Fray',
    'Night Drive|Sample Artist', 'All Of The Girls You Loved Before|Taylor Swift'];
const songs = []; for (let i = 0; i < Math.max(N, 16); i++) { const t = titles[i % titles.length].split('|'); songs.push({ title: t[0] + (i >= titles.length ? ' ' + i : ''), artist: t[1], album: 'Album ' + i, cover: covers[i % covers.length], dur: 200000 + i * 7000 }); }
const lrc = (s) => Array.from({ length: 40 }, (_, k) => '[' + ('0' + Math.floor(k * 5 / 60)).slice(-2) + ':' + ('0' + (k * 5) % 60).slice(-2) + '.00]' + s.title + ' line ' + (k + 1) + ' of the song goes here').join('\n');

// the app's log: kept (artwork timing, frames)
const lines = [];
const log = { info: (m) => lines.push([Date.now(), m]), warn: (m) => lines.push([Date.now(), 'WARN ' + m]), error: (m) => { lines.push([Date.now(), 'ERROR ' + m]); console.error('app: ' + m); }, debug() {} };

// the car's cover files: written fresh at each change, as the car does (/tmp/rig-car/cover_<n>.jpg)
const CAR = '/tmp/mediaramdisk_hu/covers'; fs.mkdirSync(CAR, { recursive: true }); fs.readdirSync(CAR).forEach((f) => { try { fs.unlinkSync(path.join(CAR, f)); } catch (e) { /* */ } });
let fileN = 0;
const carFile = (s) => { const f = path.join(CAR, 'cover_MGU_MediaEngineWifi_' + (++fileN) + '.jpg'); fs.copyFileSync(s.cover, f); return f; };

let mp = null, mpNext = null;
const signals = {
    loadConfig: (iface) => (/MediaPlayer$/.test(iface) ? { instances: ['CarPlayMedia'], fields: { currentItemMetadata: {}, currentItemTime: {}, playerState: {}, playbackSpeed: {} } } : { instances: [], fields: {} }),
    watch: (iface, inst, h) => { if (inst === 'CarPlayMedia' && h.currentItemMetadata) mp = h; if (inst === 'CarPlayMedia' && h.nextItemMetadata && !h.currentItemMetadata) mpNext = h; return Promise.resolve({ available: true, error: null }); },
};
stubs['./http'] = { client: () => ({ online: () => true, request: (m, host, p) => {
    if (host === 'lrclib.net') { const t = decodeURIComponent((/track_name=([^&]*)/.exec(p) || [])[1] || '').replace(/\+/g, ' '); const s = songs.find((x) => x.title === t) || songs[0]; return new Promise((r) => setTimeout(() => r({ status: 200, body: Buffer.from(JSON.stringify({ syncedLyrics: lrc(s), duration: s.dur / 1000 })) }), 120)); }
    // iTunes: the song's cover; every other song with this exact album (trusted), the rest another edition's name
    if (host === 'itunes.apple.com') {
        const term = decodeURIComponent((/term=([^&]*)/.exec(p) || [])[1] || '').replace(/\+/g, ' ');
        const i = songs.findIndex((x) => term.indexOf(x.title.split(' (')[0]) === 0);
        const res = i < 0 ? [] : [{ trackName: songs[i].title, artistName: songs[i].artist, collectionName: i % 2 ? songs[i].album + ' (Deluxe)' : songs[i].album, artworkUrl100: 'https://is1-ssl.mzstatic.com/rig/' + i + '/100x100bb.jpg' }];
        return new Promise((r) => setTimeout(() => r({ status: 200, body: Buffer.from(JSON.stringify({ results: res })) }), 200));
    }
    if (host === 'is1-ssl.mzstatic.com') { const i = Number((/rig\/(\d+)\//.exec(p) || [])[1]); return new Promise((r) => setTimeout(() => r({ status: 200, body: fs.readFileSync(songs[i].cover) }), 150)); }
    return new Promise((r) => setTimeout(() => r({ status: 404, body: Buffer.alloc(0) }), 150));
} }) };

// the renderer: the kit's own client, mgu-render/1, into /dev/null (premultiplying, messages, image uploads as on the car)
let gpu = null;
const gpuStart = () => {
    const { RenderClient } = require(path.join(ROOT, 'kit/runtime/renderd'));
    gpu = new RenderClient('aref_carlyrics', { info() {}, warn() {}, error() {} }, { file: '/dev/null', native: true }).connect();
    gpu.placement = { x: 0, y: 0, w: 1920, h: 720 };
    // bytes of each frame (its pictures go with it): what the car's renderer has to take in that frame
    const w0 = gpu._write.bind(gpu);
    gpu._write = (b) => { frameBytes += b.length; return w0(b); };
    const e0 = gpu._ensureImage.bind(gpu);
    gpu._ensureImage = (id) => { const before = frameBytes; e0(id); if (frameBytes > before) imgLog.push([Date.now(), id, frameBytes - before]); };
};
let frameBytes = 0;
const sendLog = [];   // [time, bytes] per frame
const imgLog = [];    // [time, image id, bytes] each picture sent
const firstFrames = [];
let pendingSong = null;
const onImage = (name, cv) => {
    const t0 = process.hrtime();
    frameBytes = 0;
    try { if (gpu) gpu.frame(cv); } catch (e) { /* sink */ }
    sendLog.push([Date.now(), frameBytes]);
    const d = process.hrtime(t0), ms = d[0] * 1000 + d[1] / 1e6;
    if (pendingSong && cv.images && cv.images.size) { /* the frame that sends pictures */ }
    return Promise.resolve(ms);
};

(async () => {
    const h = harness('aref_carlyrics', { signals, log, onImage, own: { scale: 1.165, ox: 70, oy: 36, extra: 53 }, settings: { arrangement: 'side' } });
    gpuStart();
    await h.ready();
    // the frame loop as the kit runs it: as often as the app wants (its own pacing inside)
    let running = true, frames = 0;
    (async function loop() { while (running) { try { await h.loops.MAIN(); frames++; } catch (e) { console.error(e); } await new Promise((r) => setTimeout(r, 4)); } })();
    // the stall probe: a 5 ms timer on the monotonic clock
    const stalls = []; let last = process.hrtime();
    const probe = setInterval(() => { const d = process.hrtime(last), ms = d[0] * 1000 + d[1] / 1e6; last = process.hrtime(); if (ms > 30) stalls.push([Date.now(), Math.round(ms)]); }, 5);
    const meta = (s) => [{ key: 'TITLE', value: { stringValue: s.title } }, { key: 'ARTIST', value: { stringValue: s.artist } }, { key: 'ALBUM', value: { stringValue: s.album } }, { key: 'COVER_FILE', value: { stringValue: carFile(s) } }];
    let pos = 0, cur = 0;
    const time = setInterval(() => { pos += 500; if (mp) mp.currentItemTime({ elapsed: pos, total: songs[cur].dur }); }, 500);
    const nextMeta = (s) => [{ key: 'TITLE', value: { stringValue: s.title } }, { key: 'ARTIST', value: { stringValue: s.artist } }, { key: 'ALBUM', value: { stringValue: s.album } }];
    const play = (i) => { cur = i; pos = 0; mp.currentItemMetadata(meta(songs[i])); // (CarPlay on Aref's car never fills these: none in any log, Dec 19; --next sends them anyway)
        if (mpNext && SEND_NEXT) { mpNext.nextItemMetadata(nextMeta(songs[(i + 1) % songs.length])); if (i > 0 && mpNext.prevItemMetadata) mpNext.prevItemMetadata(nextMeta(songs[i - 1])); } mp.playerState('PLAYER_STATE_PLAY'); mp.playbackSpeed(1000); mp.currentItemTime({ elapsed: 0, total: songs[i].dur }); };
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const marks = [];
    play(0); await wait(4000);
    // Next, every 5 s
    for (let i = 1; i < N; i++) { marks.push(['next', Date.now()]); play(i); await wait(7000); }
    // a burst: 4 skips 300 ms apart
    for (let i = 0; i < 4; i++) { marks.push(['fast', Date.now()]); play((N + i) % songs.length); await wait(300); }
    await wait(4000);
    // back to the regular songs, then Previous three times at a normal pace (the previous song held ahead)
    // Previous three times at a normal pace from where the burst ended (CarPlay goes back the way it came)
    await wait(3000);
    for (let i = 2; i <= 4; i++) { marks.push(['previous', Date.now()]); play((N + 4 - i) % songs.length); await wait(7000); }
    running = false; clearInterval(probe); clearInterval(time);
    await wait(200);
    // results
    const pick = (re) => lines.filter((l) => re.test(l[1])).map((l) => l[1]);
    const num = (re, s) => { const m = re.exec(s); return m ? Number(m[1]) : null; };
    const first = pick(/first frame with the new cover/).map((s) => num(/cover (\d+) ms/, s));
    const sending = pick(/first frame with the new cover/).map((s) => num(/sending (\d+)/, s));
    const decodes = pick(/artwork timing: .*decode/).map((s) => num(/decode (\d+) ms/, s));
    const blobs = pick(/colour blobs/).map((s) => num(/blobs (\d+) ms/, s)), strips = pick(/strips cut in/).map((s) => num(/in (\d+) ms/, s));
    const st = stalls.map((x) => x[1]).sort((a, b) => b - a);
    // per skip: the biggest frame in the 1.5 s after it, and all it sent then
    const prevSend = marks.filter((m) => m[0] === 'previous').map((m) => imgLog.filter((x) => x[0] >= m[1] && x[0] < m[1] + 1500).reduce((a, x) => a + x[2], 0));
    const skipSend = marks.filter((m) => m[0] === 'next').map((m) => { const f = sendLog.filter((x) => x[0] >= m[1] && x[0] < m[1] + 1500); return { max: Math.max.apply(null, f.map((x) => x[1]).concat([0])), sum: f.reduce((a, x) => a + x[1], 0) }; });
    const kb = (x) => Math.round(x / 1024);
    const pct = (a, p) => (a.length ? a.slice().sort((x, y) => x - y)[Math.min(a.length - 1, Math.floor(a.length * p))] : null);
    const res = { songs: N, frames: frames, stalls_over_30ms: st.length, stalls_over_100ms: st.filter((x) => x > 100).length, longest_stall_ms: st[0] || 0, stall_top5: st.slice(0, 5),
        first_frame_ms: { median: pct(first, 0.5), worst: Math.max.apply(null, first.concat([0])) }, sending_ms_worst: Math.max.apply(null, sending.concat([0])),
        next_skip_biggest_frame_kb: { median: kb(pct(skipSend.map((x) => x.max), 0.5)), worst: kb(Math.max.apply(null, skipSend.map((x) => x.max))) },
        next_skip_sent_kb_median: kb(pct(skipSend.map((x) => x.sum), 0.5)),
        pictures_kb_per_skip: { next: marks.filter((m) => m[0] === 'next').map((m) => kb(imgLog.filter((x) => x[0] >= m[1] && x[0] < m[1] + 1500).reduce((a, x) => a + x[2], 0))), previous: prevSend.map(kb) },
        biggest_frame_mid_song_kb: kb(Math.max.apply(null, sendLog.filter((x) => !marks.some((m) => x[0] >= m[1] && x[0] < m[1] + 1500)).map((x) => x[1]).concat([0]))),
        // mgu-render keeps at most 64 pictures an app (Dec 19: over it, it refused new ones: a blank cover)
        distinct_pictures: new Set(imgLog.map((x) => x[1])).size,
        decode_ms: { median: pct(decodes, 0.5), worst: Math.max.apply(null, decodes.concat([0])) }, blobs_ms_worst: Math.max.apply(null, blobs.concat([0])), strips_ms_worst: Math.max.apply(null, strips.concat([0])) };
    console.log(JSON.stringify(res, null, 1));
    if (res.distinct_pictures > 64) console.log('OVER THE RENDERER\'S LIMIT: ' + res.distinct_pictures + ' pictures (mgu-render keeps 64)');
    // each stall over 80 ms with what the app logged just before or after it (what caused it)
    // (Dec 21) the screen held still on purpose while a new song's cover is made ('song change held N ms'): freezes inside
    // such a hold show nothing moving stop; the ones that count are those while things move
    const holds = lines.filter((l) => /song change held (\d+) ms/.test(l[1])).map((l) => { const n = Number(/held (\d+) ms/.exec(l[1])[1]); return [l[0] - n - 60, l[0] + 60]; });
    const inHold = (x) => holds.some((h) => x[0] - x[1] >= h[0] && x[0] <= h[1] + x[1]);
    const moving = stalls.filter((x) => !inHold(x));
    // (Dec 21) the drawn frames' spacing while playing (not around song changes): even pacing is what reads as smooth
    const sends = sendLog.map((x) => x[0]), gaps = [];
    for (let i = 1; i < sends.length; i++) { const g = sends[i] - sends[i - 1]; if (g < 400 && !holds.some((h) => sends[i] >= h[0] && sends[i] <= h[1] + 1500)) gaps.push(g); }
    if (gaps.length) {
        const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length, sd = Math.sqrt(gaps.reduce((a, b) => a + (b - avg) * (b - avg), 0) / gaps.length);
        res.frame_gap = { frames: gaps.length, avg_ms: +avg.toFixed(1), spread_ms: +sd.toFixed(1), over_1_5x: gaps.filter((g) => g > avg * 1.5).length, over_50: gaps.filter((g) => g > 50).length };
    }
    res.holds = holds.length;
    res.moving_stalls_over_100ms = moving.filter((x) => x[1] > 100).length;
    res.moving_longest_ms = moving.reduce((m, x) => Math.max(m, x[1]), 0);
    res.moving_top5 = moving.map((x) => x[1]).sort((a, b) => b - a).slice(0, 5);
    res.held_stalls = stalls.length - moving.length;
    const blame = stalls.filter((x) => x[1] > 80).map((x) => ({ ms: x[1], near: lines.filter((l) => l[0] >= x[0] - x[1] - 50 && l[0] <= x[0] + 30).map((l) => l[1].slice(0, 90)) }));
    console.log('stalls over 80 ms and what ran:'); blame.forEach((b) => console.log('  ' + b.ms + ' ms: ' + (b.near.join(' | ') || '(nothing logged)')));
    if (OUT) fs.writeFileSync(OUT, JSON.stringify({ res, stalls, marks, blame, imgLog, sendLog: sendLog.filter((x) => x[1] > 20000), lines: lines.map((l) => l[1]).filter((s) => /timing|frames:|track:|artwork|song|stage/.test(s)) }, null, 1));
    // (the fake car folder goes: left behind, it made the cover tests wait on it, Dec 18)
    try { fs.rmSync('/tmp/mediaramdisk_hu', { recursive: true, force: true }); } catch (e) { /* */ }
    setTimeout(() => process.exit(0), 100);
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
