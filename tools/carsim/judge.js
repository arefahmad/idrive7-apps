#!/usr/bin/env node
'use strict';
/**
 * Car simulator: what both screens showed.   judge.js <out dir of run.js> [--step ms] [--pictures]
 * Centre: the recorded messages (tap.js) played into the real renderer, drawn at any moment. Cluster: the service's dumps.
 * The cover on a screen is told by its colours (8 x 8 parts) against every song's; between two songs, or unlike all: 'changing'.
 */
const fs = require('fs'), path = require('path'), net = require('net'), cp = require('child_process');
const D = process.argv[2], arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? Number(process.argv[i + 1]) : d; };
const STEP = arg('step', 100), SPAN = arg('span', 3000), SIM = '/opt/src/carsim', wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const Mod = require('module'), res0 = Mod._resolveFilename, AP = path.join(__dirname, '../../apps/aref_carlyrics');       // (the modules sit side by side once installed)
Mod._resolveFilename = function (q, ...a) { const m = { './lyrics': AP + '/stage/lyrics.js', './jpeg_decoder': AP + '/vendor/jpeg_decoder.js' }; return res0.call(this, m[q] || q, ...a); };
const J = JSON.parse(fs.readFileSync(D + '/shots.json', 'utf8')), ART = require('../../apps/aref_carlyrics/art/artwork.js'), PX = require('../../apps/aref_carlyrics/art/px.js');
const FRAME = 7, HELLO = 1;
const med = (a, q) => { const b = a.slice().sort((x, y) => x - y); return b.length ? b[Math.min(b.length - 1, Math.floor(b.length * (q === undefined ? 0.5 : q)))] : null; };

function readTap(f, app) {
    const b = fs.readFileSync(f), conns = {}; let o = 0;
    while (o + 16 <= b.length) { const t = b.readDoubleLE(o), id = b.readUInt32LE(o + 8), n = b.readUInt32LE(o + 12); (conns[id] = conns[id] || []).push([t, b.slice(o + 16, o + 16 + n)]); o += 16 + n; }
    let out = null;
    Object.keys(conns).forEach((id) => {
        const all = Buffer.concat(conns[id].map((x) => x[1])), ends = []; let e = 0; conns[id].forEach((x) => { e += x[1].length; ends.push([e, x[0]]); });
        const L = []; let p = 0, k = 0;
        while (p + 8 <= all.length) { const type = all.readUInt32LE(p), n = all.readUInt32LE(p + 4); if (p + 8 + n > all.length) break; while (ends[k][0] < p + 8 + n) k++; L.push({ t: ends[k][1], type: type, b: all.slice(p, p + 8 + n) }); p += 8 + n; }
        if (L.length && L[0].type === HELLO && L[0].b.indexOf(app) >= 0) out = (out || []).concat(L);
    });
    return out || [];
}
const box = (px, W, x0, y0, n) => { const c = new Uint8Array(160 * 160 * 4); for (let y = 0; y < 160; y++) for (let x = 0; x < 160; x++) { const s = ((y0 + Math.floor(y * n / 160)) * W + x0 + Math.floor(x * n / 160)) * 4, d = (y * 160 + x) * 4; c[d] = px[s]; c[d + 1] = px[s + 1]; c[d + 2] = px[s + 2]; c[d + 3] = 255; } return c; };
const gap = (a, b) => { let d = 0; for (let i = 0; i < 192; i++) d += Math.abs(a[i] - b[i]); return d / 192; };

(async () => {
    await PX.load();
    const looks = J.songs.map((s) => ART.lookOf(PX.cover(fs.readFileSync('/opt/ai-stack/car_media/pack/covers/' + s.hash + '.jpg'), 160, 0).px, 160));
    const who = (px) => { const l = ART.lookOf(px, 160), g = looks.map((x, i) => [gap(l, x), i]).sort((a, b) => a[0] - b[0]); return g[0][0] < 22 && g[1][0] > g[0][0] * 1.6 ? g[0][1] : -1; };
    const M = readTap(D + '/centre.tap', 'aref_carlyrics'), frames = M.filter((m) => m.type === FRAME);
    /* ---- frames: their spacing ---- */
    const gaps = (a, b) => { const T = frames.filter((m) => m.t >= a && m.t < b).map((m) => m.t), g = []; for (let i = 1; i < T.length; i++) g.push(T[i] - T[i - 1]); return g; };
    const near = [], far = []; J.shots.forEach((s, i) => { near.push.apply(near, gaps(s.from, s.from + 1500)); if (s.kind !== 'burst') far.push.apply(far, gaps(s.from + 1500, (J.shots[i + 1] || { from: s.from + 5000 }).from)); });
    const line = (n, g) => console.log(n + ': ' + g.length + ' frames, median ' + (med(g) || 0).toFixed(0) + ' ms apart, p95 ' + (med(g, 0.95) || 0).toFixed(0) + ', over 60 ms: ' + g.filter((x) => x > 60).length + ', over 100 ms: ' + g.filter((x) => x > 100).length + ', longest ' + Math.max.apply(null, g.concat([0])).toFixed(0));
    line('centre, 1.5 s after a skip', near); line('centre, the rest', far);
    /* ---- the centre screen, moment by moment ---- */
    const S = '/tmp/carsim-judge'; cp.execSync('rm -rf ' + S + '; mkdir -p ' + S); let said = '';
    const kid = cp.spawn(SIM + '/centre.sh', [S + '/c.sock'], { detached: true, env: Object.assign({}, process.env, { CARSIM_DRAW_US: '' }) }); kid.stdout.on('data', (d) => { said += d; }); kid.stderr.on('data', () => {});
    for (let i = 0; i < 200 && !fs.existsSync(S + '/c.sock'); i++) await wait(50);
    const sock = net.connect(S + '/c.sock'); let inb = Buffer.alloc(0); sock.on('data', (d) => { inb = Buffer.concat([inb, d]); while (inb.length >= 8 && inb.length >= 8 + inb.readUInt32LE(4)) { if (inb.readUInt32LE(0) === 102) ticks++; inb = inb.slice(8 + inb.readUInt32LE(4)); } });      // (TICKs only: a frame drawn and taken)
    let ticks = 0, fed = 0, lastFrame = null, lastSent = null; sock.on('error', () => {});
    async function centreAt(t, file) {
        while (fed < M.length && M[fed].t <= t) { if (M[fed].type === FRAME) lastFrame = M[fed]; else sock.write(M[fed].b); fed++; }
        if (!lastFrame) return null;
        if (lastFrame !== lastSent) { lastSent = lastFrame; const n = ticks; sock.write(lastFrame.b); for (let i = 0; i < 400 && ticks === n; i++) await wait(5); await wait(25); }
        said = ''; fs.writeFileSync(S + '/c.sock.cmd', 'dump ' + file + '\n'); for (let i = 0; i < 400 && said.indexOf('dumped') < 0; i++) await wait(5);
        return true;
    }
    // --shot 2 --from 300 --to 1300 --step 80: the centre screen as raw pictures (D/f-<ms>.rgba), to look at a change
    if (process.argv.indexOf('--shot') > 0) {
        const s = J.shots[arg('shot', 0)];
        for (let t = arg('from', 200); t <= arg('to', 1400); t += STEP) await centreAt(s.from + t, D + '/f-' + String(t).padStart(5, '0') + '.rgba');
        process.kill(-kid.pid, 'SIGTERM'); process.exit(0);
    }
    const bad = [], rows = [];
    for (let i = 0; i < J.shots.length; i++) {
        const s = J.shots[i], until = Math.min(s.from + SPAN, (J.shots[i + 1] || { from: 1e18 }).from), seen = [];
        for (let t = s.from + STEP; t <= until; t += STEP) { const f = S + '/f.rgba'; if (!await centreAt(t, f)) continue; const px = fs.readFileSync(f); seen.push([t - s.from, who(box(px, 1920, 318, 106, 410))]); }
        // (kept as a picture: the moment the owner would judge by)
        if (process.argv.indexOf('--pictures') > 0) { fs.mkdirSync(D + '/pics', { recursive: true }); }
        const prev = i ? J.shots[i - 1].song : -1, right = seen.filter((x) => x[1] === s.song), firstRight = right.length ? right[0][0] : null;
        seen.forEach((x) => { if (x[1] >= 0 && x[1] !== s.song && x[1] !== prev && !(s.kind.indexOf('burst') === 0)) bad.push('centre, shot ' + i + ' at ' + x[0] + ' ms: "' + J.songs[x[1]].title + '" instead of "' + s.title + '"'); });
        const back = firstRight !== null && seen.some((x) => x[0] > firstRight && x[1] >= 0 && x[1] !== s.song); if (back) bad.push('centre, shot ' + i + ': another cover came back after the right one');
        // cluster
        const cl = s.snaps.map((q) => {
            let X; try { X = JSON.parse(fs.readFileSync(D + '/' + q.name + '.cluster/index.json', 'utf8')); } catch (e) { return [q.ms, null]; }
            // (Dec 30: two cover layers and the plain tile's take turns, a waiting one is flat: the one that is seen)
            const wide = (l) => (l.turn && l.turn.sx !== undefined ? l.turn.sx : 1);
            const c = X.layers.filter((l) => (l.z === 25 || l.z === 26 || l.z === 28) && l.rect.w > 100 && l.visible && l.writes && l.opacity >= 0.03 && wide(l) > 0.02).sort((p, q) => q.opacity * wide(q) - p.opacity * wide(p))[0]; if (!c) {
                // (versions before 1.40: a cover drawn by the app was part of the names' picture)
                const p = X.layers.filter((l) => l.z === 23 && l.width === 420 && l.visible && l.writes)[0]; if (!p) return [q.ms, 'dark', 0];
                return [q.ms, who(box(fs.readFileSync(D + '/' + q.name + '.cluster/' + p.file), 420, 125, 91, 170)), p.opacity];
            }
            const px = fs.readFileSync(D + '/' + q.name + '.cluster/' + c.file); return [q.ms, who(box(px, c.width, 0, 0, c.width)), c.opacity];
        });
        const cr = cl.filter((x) => x[1] === s.song && x[2] > 0.95), crAny = cl.filter((x) => x[1] === s.song);
        // (the last song's cover, with its own title, stays till the new one is there, at most ~1 s and the turn)
        cl.forEach((x) => { if (typeof x[1] === 'number' && x[1] >= 0 && x[1] !== s.song && x[2] > 0.6 && x[0] > (x[1] === prev ? 1800 : 260)) bad.push('cluster, shot ' + i + ' at ' + x[0] + ' ms: "' + J.songs[x[1]].title + '" (opacity ' + x[2].toFixed(2) + ') instead of "' + s.title + '"'); });
        rows.push({ kind: s.kind, title: s.title, packed: s.packed, cover: s.delays.cover || 350, centre: firstRight, cluster: crAny.length ? crAny[0][0] : null, clusterFull: cr.length ? cr[0][0] : null });
        console.log((s.kind + '                ').slice(0, 22) + (s.packed ? 'known ' : 'new   ') + 'cover file at +' + String((s.delays.title || 90) + (s.delays.cover || 240)).padStart(4) + ' ms | centre right at ' + String(firstRight).padStart(5) + ' | cluster right at ' + String(crAny.length ? crAny[0][0] : null).padStart(5) + ', full ' + String(cr.length ? cr[0][0] : null).padStart(5) + ' | "' + s.title + '"');
    }
    console.log(bad.length ? 'WRONG COVERS:\n  ' + bad.join('\n  ') : 'no wrong cover on either screen');
    fs.writeFileSync(D + '/judge.json', JSON.stringify({ rows: rows, bad: bad, near: near, far: far }));
    sock.destroy(); try { process.kill(-kid.pid, 'SIGTERM'); } catch (e) { /* */ } setTimeout(() => process.exit(0), 500);
})().catch((e) => { console.error(e); process.exit(1); });
