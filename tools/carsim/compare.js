#!/usr/bin/env node
'use strict';
/** Car simulator: several runs a version, taken in turn (a shared box changes speed), then the middle one of each number.
 *   compare.js <name>=<stage> <name>=<stage> ... [--runs 4]      numbers from the centre's recorded messages and the apps' logs */
const fs = require('fs'), cp = require('child_process'), path = require('path');
const i0 = process.argv.indexOf('--runs'), RUNS = i0 > 0 ? Number(process.argv[i0 + 1]) : 4, V = process.argv.slice(2).filter((a) => /=/.test(a)).map((a) => a.split('='));
const med = (a) => { const b = a.filter((x) => x !== null).sort((x, y) => x - y); return b.length ? b[Math.floor(b.length / 2)] : null; };
function frames(f) {        // times of Car Lyrics' FRAME messages
    const b = fs.readFileSync(f), C = {}; let o = 0;
    while (o + 16 <= b.length) { const id = b.readUInt32LE(o + 8), n = b.readUInt32LE(o + 12); (C[id] = C[id] || []).push([b.readDoubleLE(o), b.slice(o + 16, o + 16 + n)]); o += 16 + n; }
    const T = []; Object.keys(C).forEach((id) => { if (C[id][0][1].indexOf('aref_carlyrics') < 0) return; let need = 0, head = Buffer.alloc(0);
        C[id].forEach((x) => { let d = x[1]; while (d.length) { if (need) { const k = Math.min(need, d.length); need -= k; d = d.slice(k); continue; } const k = Math.min(8 - head.length, d.length); head = Buffer.concat([head, d.slice(0, k)]); d = d.slice(k); if (head.length === 8) { if (head.readUInt32LE(0) === 7) T.push(x[0]); need = head.readUInt32LE(4); head = Buffer.alloc(0); } } }); });
    return T.sort((a, b2) => a - b2);
}
const R = {}; V.forEach((v) => { R[v[0]] = []; });
for (let r = 0; r < RUNS; r++) V.forEach((v) => {
    const out = '/dev/shm/carsim-cmp';
    cp.spawnSync(process.execPath, [path.join(__dirname, 'run.js'), '--stage', v[1], '--only', 'next,previous', '--gap', '4000', '--out', out], { timeout: 120000 });
    let J; try { J = JSON.parse(fs.readFileSync(out + '/shots.json', 'utf8')); } catch (e) { console.log(v[0] + ': run failed'); return; }
    const T = frames(out + '/centre.tap'), S = J.shots.slice(1), g = []; let quiet = [];
    S.forEach((s) => { const a = T.filter((t) => t >= s.from + 200 && t < s.from + 3800), d = []; for (let i = 1; i < a.length; i++) d.push(a[i] - a[i - 1]); g.push(d); quiet = quiet.concat(d.filter((x, i) => a[i] > s.from + 2000)); });
    // the still moment at a skip (the last page held till the new cover is ready, 350 ms at most) is meant: the first gap in the first 0.7 s
    let hold = []; S.forEach((s, k) => { const a = T.filter((t) => t >= s.from + 60 && t < s.from + 3800), d = []; let h = 0; for (let i = 1; i < a.length; i++) { const x = a[i] - a[i - 1]; if (!h && x > 90 && a[i - 1] < s.from + 700) { h = x; continue; } d.push(x); } hold.push(h); g[k] = d; });
    const all = [].concat.apply([], g), hub = fs.readFileSync(out + '/aref_hub.log', 'utf8'), cov = (hub.match(/cover (fading in|on the cluster) (\d+) ms after the change/g) || []).map((x) => Number(/(\d+) ms/.exec(x)[1])).slice(1);
    const row = { hold: med(hold.map(Math.round)), over60: all.filter((x) => x > 60).length, over100: all.filter((x) => x > 100).length, longest: Math.round(Math.max.apply(null, all.concat([0]))), quietOver50: quiet.filter((x) => x > 50).length, clusterCover: med(cov) };
    R[v[0]].push(row); console.log(v[0] + ' run ' + (r + 1) + ' ' + JSON.stringify(row));
});
V.forEach((v) => { const k = Object.keys(R[v[0]][0] || {}); console.log('MEDIAN ' + v[0] + ' ' + JSON.stringify(k.reduce((o, q) => { o[q] = med(R[v[0]].map((x) => x[q])); return o; }, {}))); });
