#!/usr/bin/env node
'use strict';
/**
 * Car simulator: both screens at once, an iPhone on CarPlay skipping songs.
 *   node tools/carsim/run.js --stage <stage dir> --out <dir> [--load N] [--gap ms] [--only next,burst,...]
 * Real: the apps as built for the car (stage.sh), on the car's Node, each its own process as there; the cluster service
 * (cluster-render) and the centre renderer (mgu-renderd), both from /opt/src/carsim. Stand-ins: BMW's SDK and vehicle bus
 * (stubs/), the displays behind the renderers, the iPhone (this file). No network: as the car with no hotspot.
 * After each skip both screens are saved at a few moments and the cover on each is compared with every song's.
 */
const fs = require('fs'), path = require('path'), net = require('net'), cp = require('child_process');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const SIM = '/opt/src/carsim', STAGE = arg('stage', SIM + '/stage/new'), OUT = arg('out', '/tmp/carsim-out'), LOAD = Number(arg('load', 0)), GAP = Number(arg('gap', 5000));
const N8 = '/opt/node8/node-v8.16.2-linux-x64/bin/node', PACK = '/opt/ai-stack/car_media/pack', RUN = '/tmp/carsim', CARS = '/tmp/mediaramdisk_hu/covers';
const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
cp.execSync('rm -rf ' + RUN + ' ' + OUT + ' /tmp/mediaramdisk_hu /tmp/aref_covers'); [RUN, OUT, CARS].forEach((d) => fs.mkdirSync(d, { recursive: true }));
const t0 = Date.now(), log = (m) => { const s = ((Date.now() - t0) / 1000).toFixed(2) + ' ' + m; console.log(s); fs.appendFileSync(OUT + '/run.log', s + '\n'); };
const kids = [];
const start = (name, cmd, args, opts) => {
    const out = fs.openSync(OUT + '/' + name + '.out', 'a'), k = cp.spawn(cmd, args, Object.assign({ stdio: ['ignore', out, out], detached: true }, opts));
    kids.push(k); k.on('exit', (c, s) => { if (!ending) log('!! ' + name + ' ended (' + (s || c) + ')'); }); return k;
};
let ending = false;
const end = (code) => { ending = true; kids.forEach((k) => { try { process.kill(-k.pid, 'SIGTERM'); } catch (e) { /* gone */ } }); setTimeout(() => { kids.forEach((k) => { try { process.kill(-k.pid, 'SIGKILL'); } catch (e) { /* gone */ } }); process.exit(code); }, 1500); };
process.on('SIGINT', () => end(1)); process.on('SIGTERM', () => end(1));

/* ---- the vehicle bus (stubs/someip) ---- */
const MP = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', CPM = 'de.bmw.infotainment.a4a.carplay.CarPlayManager', HMS = 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState';
const socks = new Set(), last = new Map(), up = new Set();
const say = (o) => { const s = JSON.stringify(o) + '\n'; socks.forEach((x) => x.write(s)); };
const sig = (i, n, f, v) => { const o = { i: i, n: n, f: f, v: v }; last.set(i + n + f, o); say(o); };
net.createServer((s) => {
    socks.add(s); s.on('close', () => socks.delete(s)); s.on('error', () => {}); s.setEncoding('utf8');
    last.forEach((o) => s.write(JSON.stringify(o) + '\n'));
    let left = ''; s.on('data', (d) => { const L = (left + d).split('\n'); left = L.pop(); L.forEach((x) => { try { const m = JSON.parse(x); if (m.up) { up.add(m.up); log(m.up + ' started'); } } catch (e) { /* */ } }); });
}).listen(RUN + '/bus.sock');

/* ---- the iPhone ---- */
const tracks = JSON.parse(fs.readFileSync('/opt/ai-stack/car_media/tracks.json', 'utf8'));
const hash = (t) => require('crypto').createHash('sha1').update('v2|' + key(t)).digest('hex').slice(0, 16);
const LYR = require('../../apps/aref_carlyrics/stage/lyrics.js');
const norm = (s) => (LYR.foldAscii || LYR.fold)(String(s || '')).toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
function key(t) { return norm(t.title) + '|' + norm(t.artist) + '|' + norm(t.album); }
const seenCover = new Set(), songs = [];
Object.keys(tracks).forEach((k) => {
    const t = tracks[k]; if (songs.length >= 14 || t.lyrics !== 'synced' || !t.album || !/^[\x20-\x7e]+$/.test(t.title + t.artist)) return;
    const f = PACK + '/covers/' + hash(t) + '.jpg'; if (!fs.existsSync(f)) return;
    const b = fs.readFileSync(f), h = require('crypto').createHash('md5').update(b).digest('hex'); if (b.length < 30000 || seenCover.has(h)) return;
    seenCover.add(h); songs.push({ title: t.title, artist: t.artist, album: t.album, dur: t.carLen || 210000, jpg: b, hash: hash(t) });
});
let fileN = 40, cur = null, pos = 0, playing = false, gen = 0;
const kv = (k, v) => ({ key: k, value: { stringValue: v } });
// one skip as CarPlay sends it here (skips.json: the delays from the car's log): paused, the title and the rest, playing, the cover
// file written a moment later under a new number
function play(s, o) {
    o = Object.assign({ title: 90, cover: 240 }, o); const g = ++gen, f = CARS + '/cover_MGU_MediaEngineWifi_' + (++fileN) + '.jpg';
    const at = (ms, fn) => setTimeout(() => { if (g === gen) fn(); }, ms);
    playing = false; sig(MP, 'CarPlayMedia', 'playbackSpeed', 0);
    at(o.title, () => { cur = s; pos = 0; s.at = Date.now();
        sig(MP, 'CarPlayMedia', 'currentItemMetadata', [kv('GENRE', 'Pop'), kv('ARTIST', s.artist), kv('ALBUM', s.album), kv('TITLE', s.title)].concat(o.named === false ? [] : [kv('COVER_FILE', f)]));
        sig(MP, 'CarPlayMedia', 'currentItemTime', { elapsed: 0, total: s.dur }); });
    at(o.title + 60, () => { playing = true; sig(MP, 'CarPlayMedia', 'playerState', 'PLAYER_STATE_PLAY'); sig(MP, 'CarPlayMedia', 'playbackSpeed', 1000); });
    at(o.title + o.cover, () => { fs.writeFileSync(f + '.tmp', s.jpg); fs.renameSync(f + '.tmp', f); });
}
setInterval(() => { if (playing && cur) { pos += 452; sig(MP, 'CarPlayMedia', 'currentItemTime', { elapsed: pos, total: cur.dur }); } }, 452);

/* ---- what each screen shows ---- */
let clusterDump = 0;
const has = (f, re) => { try { return re.test(fs.readFileSync(f, 'utf8')); } catch (e) { return false; } };
async function snap(name) {
    const c = OUT + '/' + name + '.cluster'; fs.mkdirSync(c, { recursive: true }); clusterDump++;
    const at = Date.now();
    fs.writeFileSync(RUN + '/cluster.sock.cmd', 'dump ' + c + '\n');
    for (let i = 0; i < 100 && !has(OUT + '/cluster.out', new RegExp('dumped \\d+ ' + c.replace(/[.\/]/g, '\\$&') + '\\s')); i++) await wait(10);
    return at;
}
const shots = [];
const MOMENTS = [150, 300, 450, 600, 800, 1000, 1400, 2000, 3000, 4500];
async function skip(kind, s, o) {
    log(kind + ': "' + s.title + '"' + (s.packed ? ' (cover known)' : ' (cover only from the car)')); play(s, o); const from = Date.now(), n = shots.length;
    const row = { kind: kind, song: songs.indexOf(s), title: s.title, packed: !!s.packed, from: from, delays: o || {}, snaps: [] }; shots.push(row);
    for (const ms of MOMENTS) { if (ms > (o && o.for || GAP)) break; await wait(Math.max(0, from + ms - Date.now())); const name = 's' + String(n).padStart(2, '0') + '-' + String(ms).padStart(4, '0'); const at = await snap(name); row.snaps.push({ name: name, ms: at - from }); }
    await wait(Math.max(0, from + (o && o.for || GAP) - Date.now()));
}

(async () => {
    const env = Object.assign({}, process.env, { NG_CR_CLIENT: SIM + '/cluster-render/js/cluster_render_client.js', NG_CR_SOCK: RUN + '/cluster.sock', MGU_RENDERD_SOCKET: RUN + '/tap.sock', CARSIM_BUS: RUN + '/bus.sock' });
    start('cluster', SIM + '/cluster.sh', [RUN + '/cluster.sock']);
    start('centre', SIM + '/centre.sh', [RUN + '/centre.sock'], { env: Object.assign({}, env, { CARSIM_DRAW_US: arg('draw', '3600') }) });       // (3.6 ms a frame: the car's own median, 747 log lines)
    for (let i = 0; i < 200 && !(fs.existsSync(RUN + '/cluster.sock') && fs.existsSync(RUN + '/centre.sock')); i++) await wait(50);
    start('tap', process.execPath, [__dirname + '/tap.js', RUN + '/tap.sock', RUN + '/centre.sock', OUT + '/centre.tap']);
    // half the songs' covers are in the homelab's pack on the car, the others only come from the car itself
    const L = STAGE + '/aref_carlyrics/data', E = STAGE + '/aref_hub/data/aref_eta';
    cp.execSync('rm -rf ' + L + '/covers ' + E + '/covers; mkdir -p ' + L + '/covers ' + L + '/lyrics ' + E + '/covers; rm -f ' + STAGE + '/*/data/*.log*');
    songs.forEach((s, i) => {
        s.packed = i % 2 === 0; if (!s.packed) return;
        [['raw480', L, '480'], ['raw300', E, '300']].forEach((q) => { const f = PACK + '/' + q[0] + '/' + s.hash + '.' + q[2] + '.rgba.z'; if (fs.existsSync(f)) fs.copyFileSync(f, q[1] + '/covers/' + path.basename(f)); });
        fs.writeFileSync(L + '/covers/' + s.hash + '.jpg', s.jpg); fs.writeFileSync(L + '/covers/' + s.hash + '.jpg.album', '');
        const e3 = PACK + '/covers300/' + s.hash + '.jpg'; if (fs.existsSync(e3)) { fs.copyFileSync(e3, E + '/covers/' + s.hash + '.jpg'); fs.writeFileSync(E + '/covers/' + s.hash + '.jpg.album', ''); }
    });
    cp.execSync('cp -rn ' + PACK + '/lyrics/. ' + L + '/lyrics/ 2>/dev/null || true');
    // --nolyr 2,4: these songs have no lyrics (the big cover with the names beside it)
    arg('nolyr', '').split(',').filter(Boolean).forEach((i) => fs.readdirSync(L + '/lyrics').forEach((f) => { const b = fs.readFileSync(L + '/lyrics/' + f, 'utf8'); if (b.indexOf(JSON.stringify(songs[i].title).slice(1, -1)) >= 0) fs.unlinkSync(L + '/lyrics/' + f); }));
    sig(CPM, 'CarPlayManagerInst1', 'projectedGuidanceActive', false);
    sig(HMS, 'HMI_CID', 'trackProgress', { progress: 0 });
    // other programs' load, on the cores the apps have (the car: 5-25 of load on 4 cores)
    for (let i = 0; i < LOAD; i++) start('load' + i, 'sh', ['-c', 'while :; do :; done']);
    // the car's chip: about 4 times slower than a homelab core (decode and unpack times in its logs); --slow 1: full speed
    const SLOW = Number(arg('slow', 4)), slow = SLOW > 1 ? ['systemd-run', '--scope', '--quiet', '-p', 'CPUQuota=' + Math.round(100 / SLOW) + '%', '-p', 'CPUQuotaPeriodSec=5ms'] : [];
    const app = (id) => start(id, (slow[0] || 'unshare'), slow.slice(1).concat(slow.length ? ['unshare'] : [], ['-n', N8].concat(arg('node', '').split(' ').filter(Boolean), ['--expose-gc', '--serialize_eager', '--max_old_space_size=192', STAGE + '/' + id + '/source/javascript/app.js'])), { cwd: STAGE + '/' + id + '/data', env: Object.assign({}, env, { CARSIM_APP: id }) });
    app('aref_hub'); app('aref_carlyrics');
    for (let i = 0; i < 600 && up.size < 2; i++) await wait(100);
    await wait(1500); say({ sdk: 'open', app: 'aref_carlyrics' }); await wait(1500);
    const only = arg('only', '').split(',').filter(Boolean), want = (k) => !only.length || only.indexOf(k) >= 0;
    log('first song after the start'); await skip('first', songs[0], { for: 9000 });
    if (want('next')) for (let i = 1; i <= 6; i++) await skip('next', songs[i], { cover: [240, 150, 1000, 240, 1600, 210][i - 1] });
    if (want('previous')) { await skip('previous', songs[5]); await skip('previous', songs[4]); }
    if (want('burst')) { for (const i of [7, 8, 9]) await skip('burst', songs[i], { for: 350, title: 60 }); await skip('burst end', songs[10]); }
    if (want('unnamed')) await skip('next, file not named', songs[11], { named: false, cover: 700 });
    if (want('quiet')) { log('no skips: 20 s of lyrics'); await wait(20000); }
    fs.writeFileSync(OUT + '/shots.json', JSON.stringify({ t0: t0, songs: songs.map((s) => ({ title: s.title, artist: s.artist, hash: s.hash, packed: s.packed })), shots: shots }, null, 1));
    ['aref_carlyrics', 'aref_hub'].forEach((a) => { try { fs.copyFileSync(STAGE + '/' + a + '/data/' + a + '.log', OUT + '/' + a + '.log'); } catch (e) { log('no log of ' + a); } });
    log('done'); end(0);
})().catch((e) => { console.error(e); end(1); });
