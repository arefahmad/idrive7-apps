'use strict';
// session.js and player.js of the Stremio service on their own: what the bug check of Jan 1 found. node test/stremio_session.test.js
const path = require('path'), fs = require('fs'), N = path.join(__dirname, '..', 'native', 'aref-stremio'), { createSession } = require(path.join(N, 'session')), { createPlayer } = require(path.join(N, 'player'));
let bad = 0; const ok = (c, n, m) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (m !== undefined ? '  (' + m + ')' : '')); if (!c) bad++; }, tick = (ms) => new Promise((r) => setTimeout(r, ms || 10));
(async () => {
    const S = (id, kbps) => ({ id, url: 'u' + id, kbps, res: 1080, codec: 'h264', cached: true }), starts = [], saved = []; let n = 0;
    const list = [S('a', 9000), S('b', 5000), S('c', 2000), S('d', 1200)], sm = { meta: () => Promise.resolve({ key: 'k', type: 'movie', title: 'F', duration: 6000 }), streams: () => Promise.resolve({ list: list.slice() }), next: () => Promise.resolve(null), subtitles: () => Promise.resolve([]), streamView: (s) => ({ name: s.id }), progress: () => ({ at: (p) => saved.push(p), done: (p) => saved.push(p) }) };
    const ps = createSession({ sm, relay: { open: (f) => Promise.resolve({ url: f.url }), drop() {}, state: () => ({ kbps: 4000, bytes: 0 }) }, log() {}, sink: { start(id, env) { n = id; starts.push(env); }, ctl() {}, stop() {} } });
    const tracks = { ev: 'tracks', list: [{ i: 1, type: 'audio', codec: 'ac3', lang: 'eng', title: '', ch: 6, ok: true, def: true }, { i: 2, type: 'audio', codec: 'ac3', lang: 'fre', title: '', ch: 6, ok: true }, { i: 3, type: 'sub', codec: 'subrip', lang: 'fre', title: '', ok: true }] };
    const open = async (pos) => { await tick(); ps.onPlayer(n, tracks); await tick(); ps.onPlayer(n, { ev: 'open', duration: 6000 }); ps.onPlayer(n, { ev: 'tick', pos, state: 'playing' }); };
    await ps.play({ key: 'k', offset: 0, quality: 'auto' }); await open(100); ps.audio(2); await open(100); ps.subtitle('3'); await open(400);
    for (let i = 0; i < 2; i++) { ps.onPlayer(n, { ev: 'tick', pos: 400, state: 'buffering' }); ps.onPlayer(n, { ev: 'tick', pos: 400, state: 'playing' }); }
    await tick(); ok(starts[starts.length - 1].MGU_INPUT_URL === 'uc' && starts[starts.length - 1].MGU_START_S === '400', 'dry twice: the lighter one, from the same place', starts[starts.length - 1].MGU_INPUT_URL);
    ps.onPlayer(n, tracks); await tick(); ok(starts[starts.length - 1].MGU_AUDIO_INDEX === '2' && starts[starts.length - 1].MGU_SUB_INDEX === '3', 'the sound and the subtitles chosen go over to it', JSON.stringify(starts[starts.length - 1]));
    ps.onPlayer(n, { ev: 'error', error: 'does not open' }); ps.onPlayer(n, { ev: 'exit', code: 2 }); await tick(); ok(['ub', 'ud'].indexOf(starts[starts.length - 1].MGU_INPUT_URL) >= 0, 'it does not open: another one is tried, not the same again', starts[starts.length - 1].MGU_INPUT_URL);
    await open(401); ps.pause(); ps.onPlayer(n, { ev: 'exit', code: 139 }); const c = starts.length; await tick(30); ok(ps.status().state === 'paused' && starts.length === c, 'the player goes while paused: it stays paused'); ps.resume(); await tick(); ok(starts.length === c + 1 && starts[c].MGU_START_S === '401', 'resume starts it there'); ps.close();
    /* one player at a time */
    const D = fs.mkdtempSync('/tmp/strplayer-'), sh = path.join(D, 'p.sh'); fs.writeFileSync(sh, '#!/bin/bash\ntrap "sleep 0.6; echo off >> ' + D + '/log; exit 0" TERM\necho on >> ' + D + '/log\nwhile :; do sleep 0.05; done\n'); fs.chmodSync(sh, 0o755);
    const pl = createPlayer({ bin: sh, log() {}, videoPath: path.join(D, 'v'), uid: null }); pl.start(1); await tick(200); pl.stop(1); pl.start(2); pl.stop(2); pl.start(3); await tick(1300); ok(fs.readFileSync(D + '/log', 'utf8') === 'on\noff\non\n', 'a skip: the new player waits till the old one has let go of the sound', JSON.stringify(fs.readFileSync(D + '/log', 'utf8'))); pl.killSync();
    console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(e.stack); process.exit(1); });
