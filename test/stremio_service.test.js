'use strict';
/**
 * The Stremio service (native/aref-stremio) end to end, off the car: a stand-in Stremio (sign-in link, profiles, add-ons, library) and a stand-in add-on with a
 * real film file, the service itself, its client process and the real player (no GPU: pictures are timed and counted; no sound device). Needs ffmpeg.
 * Run: node -r ./tools/node8_shim.js test/stremio_service.test.js
 */
const fs = require('fs'), path = require('path'), http = require('http'), cp = require('child_process'), urlm = require('url');
const N = path.join(__dirname, '..', 'native', 'aref-stremio'), D = fs.mkdtempSync('/tmp/stremio-test-');
let bad = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more !== undefined ? '  (' + more + ')' : '')); if (!c) bad++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { const v = await f(); if (v) return v; await wait(100); } return f(); };
const S = require(path.join(N, 'stremio.js'));

/* ---------- parts on their own ---------- */
{
    const ids = ['tt1:0:1', 'tt1:1:1', 'tt1:1:2', 'tt1:1:3', 'tt1:2:1'], w = S.marksWrite([false, true, true, false, false], ids);
    ok(/^tt1:1:2:3:/.test(w) && S.marksRead(w, ids).join() === 'false,true,true,false,false', 'marks: written and read back', w);
    ok(S.marksRead(w, ['tt1:0:1', 'tt1:0:2'].concat(ids.slice(1))).join() === 'false,false,true,true,false,false', 'marks: a special added before them moves them along');
    ok(S.marksRead('tt9:9:9:3:eJxjAAAAAQAB', ids) === null && S.marksRead('x', ids) === null, 'marks: unreadable ones are not taken for "nothing seen"');
    ok(S.marksRead('tt2934286:1:5:5:eJyTZwAAAEAAIA==', ['tt2934286:1:1', 'tt2934286:1:2', 'tt2934286:1:3', 'tt2934286:1:4', 'tt2934286:1:5', 'tt2934286:1:6']).join() === 'true,true,true,true,true,false', 'marks: the example in Stremio\'s own code');
    const r = (n, t, f, size) => S.readStream({ name: n, title: t, behaviorHints: { filename: f, videoSize: size } }, 7200);
    const list = { a: r('[RD+] Torrentio\n4k DV | HDR', 'Film 2024 2160p REMUX HEVC TrueHD\n\u{1F4BE} 60 GB'), b: r('[RD+] Torrentio\n1080p', 'Film.2024.1080p.WEB-DL.DDP5.1.H.264\n\u{1F4BE} 6.2 GB'), c: r('[RD download] Torrentio\n1080p', 'Film.2024.1080p.BluRay.x264 \u{1F4BE} 9 GB'), d: r('[RD+] Torrentio\n720p', 'Film.2024.720p.x264 \u{1F4BE} 1.4 GB'), e: r('[RD+]\n1080p', 'Film 1080p AV1 3 GB'), f: r('[RD+]\nCAM', 'Film 2024 1080p HDCAM x264 2 GB') };
    const best = (w2) => Object.keys(list).sort((x, y) => S.score(list[y], S.WANT[w2]) - S.score(list[x], S.WANT[w2]));
    ok(best('auto')[0] === 'b', 'streams: automatic takes the cached 1080p H.264', best('auto').join(' ')); ok(best('best')[0] === 'a', 'streams: best takes the 4K one', best('best').join(' ')); ok(best('720')[0] === 'd', 'streams: 720p when asked', best('720').join(' '));
    ok(list.a.hdr && list.a.sound === 'TrueHD' && !list.b.hdr && list.b.codec === 'h264' && Math.round(list.b.kbps / 100) === 74 && !list.c.cached, 'streams: read from their text');
    const c = S.cues(Buffer.from('﻿1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i>\r\nthere\r\n\r\n2\r\n00:01:00,000 --> 00:01:02,000\r\n{\\an8}Up\r\n'));
    ok(c.length === 2 && c[0].join('|') === '1.5|3|Hello\nthere' && c[1].join('|') === '60|62|Up', 'subtitles: SRT read');
}

(async () => {
    /* ---------- a film: H.264, a French AC-3 sound first, an English DTS one, English text subtitles ---------- */
    const srt = path.join(D, 'a.srt'), film = path.join(D, 'film.mkv');
    fs.writeFileSync(srt, Array.from({ length: 30 }, (x, i) => (i + 1) + '\n00:00:' + ('0' + i * 2).slice(-2) + ',000 --> 00:00:' + ('0' + (i * 2 + 1)).slice(-2) + ',500\nLine ' + i + '\n').join('\n'));
    const ff = cp.spawnSync('ffmpeg', ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=24:d=90', '-f', 'lavfi', '-i', 'sine=440:d=90', '-f', 'lavfi', '-i', 'sine=880:d=90', '-i', srt, '-map', '0', '-map', '1', '-map', '2', '-map', '3',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '48', '-bf', '2', '-c:a:0', 'ac3', '-c:a:1', 'dca', '-strict', '-2', '-ac', '6', '-c:s', 'srt', '-metadata:s:a:0', 'language=fre', '-metadata:s:a:1', 'language=eng', '-metadata:s:s:0', 'language=eng', film], { encoding: 'utf8' });
    if (ff.status !== 0) { ok(false, 'the test film', ff.stderr); process.exit(1); }
    const bytes = fs.readFileSync(film), SECRET = 'rdkey0123456789';

    /* ---------- a stand-in Stremio and add-on ---------- */
    let entered = false, cut = 0, served = 0, port, slow = 0, lightly = false;
    const lib = { tt1: { _id: 'tt1', name: 'Show', type: 'series', removed: false, temp: false, _ctime: '2026-01-01T00:00:00Z', _mtime: '2026-12-01T00:00:00Z', poster: null, mine: 'kept', state: { timeOffset: 20000, duration: 90000, video_id: 'tt1:1:1', timeWatched: 0, timesWatched: 0, watched: null, season: 0 } } }, puts = [];
    const vids = [[1, 1], [1, 2], [2, 1]].map((x) => ({ id: 'tt1:' + x[0] + ':' + x[1], season: x[0], episode: x[1], name: 'Ep ' + x.join('.'), released: '2024-01-0' + x[1] + 'T00:00:00Z' })).concat([{ id: 'tt1:3:1', season: 3, episode: 1, name: 'Later', released: '2099-01-01T00:00:00Z' }]);
    const srv = http.createServer((q, a) => {
        const u = urlm.parse(q.url, true), me = 'http://127.0.0.1:' + port, j = (o) => { a.writeHead(200, { 'Content-Type': 'application/json' }); a.end(JSON.stringify(o)); };
        if (u.pathname === '/link/create') return j({ result: { success: true, code: 'ABCD', link: 'https://link.stremio.com/ABCD' } });
        if (u.pathname === '/link/read') return j(entered ? { result: { success: true, authKey: 'MASTER' } } : { error: { message: 'not yet' } });
        if (/^\/api\//.test(u.pathname)) {
            let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
                b = JSON.parse(b); const m = u.pathname.slice(5);
                if (m === 'getUser') return j({ result: { email: 'a@b.c', premiumPrefs: { userProfiles: { p1: { name: 'Aref', avatar: 3 }, p2: { name: 'Laila', avatar: null, gravatar: 'https://gravatar.com/avatar/' + 'a1'.repeat(32) + '?s=80' } } } } });
                if (m === 'premiumPrefs/authenticateProfile') return j({ result: { authKey: 'PROFILE-' + b.profileId } });
                if (b.authKey !== 'PROFILE-p1' && b.authKey !== 'MASTER') return j({ error: { message: 'Session does not exist' } });
                if (m === 'addonCollectionGet') return j({ result: { addons: [{ transportUrl: me + '/' + SECRET + '/manifest.json', manifest: { id: 'x.y', name: 'Test add-on', types: ['movie', 'series'], idPrefixes: ['tt'], resources: ['catalog', 'meta', 'stream', 'subtitles'], catalogs: [{ type: 'movie', id: 'top', name: 'Popular', extra: [{ name: 'search' }, { name: 'skip' }] }] } },
                    { transportUrl: 'https://v3-cinemeta.strem.io/manifest.json', manifest: { id: 'c', name: 'C', types: [], resources: [], catalogs: [] } }, { transportUrl: 'https://opensubtitles-v3.strem.io/manifest.json', manifest: { id: 'o', name: 'O', types: [], resources: [], catalogs: [] } }] } });
                if (m === 'datastoreGet') return j({ result: b.all ? Object.keys(lib).map((k) => lib[k]) : b.ids.map((i) => lib[i]).filter(Boolean) });
                if (m === 'datastorePut') { b.changes.forEach((x) => { lib[x._id] = x; puts.push(JSON.parse(JSON.stringify(x))); }); return j({ result: { success: true } }); }
                return j({ error: { message: 'unknown ' + m } });
            });
            return undefined;
        }
        const p = decodeURIComponent(u.pathname);
        if (p.indexOf('/' + SECRET + '/meta/series/tt1') === 0) return j({ meta: { id: 'tt1', type: 'series', name: 'Show', runtime: '45 min', videos: vids.slice().reverse() } });
        if (p.indexOf('/' + SECRET + '/meta/movie/tt5') === 0) return j({ meta: { id: 'tt5', type: 'movie', name: 'Film', runtime: '90 min', releaseInfo: '2024' } });
        if (p.indexOf('/' + SECRET + '/catalog/') === 0) return j({ metas: /skip/.test(p) ? [] : [{ id: 'tt5', type: 'movie', name: 'Film', releaseInfo: '2024' }] });
        if (p.indexOf('/' + SECRET + '/stream/') === 0) return j({ streams: lightly ? [{ name: '[RD+] T\n1080p', title: 'Heavy.1080p.x264 5 GB', url: me + '/film.mkv?h' }, { name: '[RD+] T\n480p', title: 'Light.480p.x264 0.7 GB', url: me + '/film.mkv?l' }] : [{ infoHash: 'ff', name: 'torrent' }, { name: '[RD+] T\n1080p', title: 'Bad.1080p.x264 2 GB', url: me + '/gone.mkv' }, { name: '[RD+] T\n720p', title: 'Good.720p.x264 1 GB', url: me + '/hop?' + SECRET, behaviorHints: { filename: 'Good.720p.x264.mkv', bingeGroup: 'g1' } }] });
        if (p.indexOf('/' + SECRET + '/subtitles/') === 0) return j({ subtitles: [{ id: '1', lang: 'eng', url: me + '/sub.srt' }, { id: '2', lang: 'ara', url: me + '/sub.srt' }] });
        if (p === '/sub.srt') { a.writeHead(200); return a.end('1\n00:00:00,000 --> 00:01:20,000\nFrom the add-on\n'); }
        if (p === '/face.png') { a.writeHead(200); return a.end(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64')); }
        if (p === '/hop') { a.writeHead(302, { Location: '/film.mkv' }); return a.end(); }
        if (p === '/film.mkv') {
            const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || ''), s = m ? Number(m[1]) : 0, e = m && m[2] ? Number(m[2]) : bytes.length - 1;
            a.writeHead(206, { 'Content-Range': 'bytes ' + s + '-' + e + '/' + bytes.length, 'Content-Length': e - s + 1 });
            served++;
            if (cut > 0 && e - s > 300000) { cut--; a.write(bytes.slice(s, s + 150000)); setTimeout(() => a.destroy ? a.destroy() : q.socket.destroy(), 60); return undefined; }
            if (slow && /\?h/.test(q.url)) { let at = s; const go = () => { if (a.finished || q.socket.destroyed) return; if (!slow) { a.end(bytes.slice(at, e + 1)); return; } const z = Math.min(e + 1, at + slow); a.write(bytes.slice(at, z)); at = z; if (at > e) a.end(); else setTimeout(go, 100); }; go(); return undefined; }
            return a.end(bytes.slice(s, e + 1));
        }
        a.writeHead(404); return a.end();
    });
    await new Promise((r) => srv.listen(0, '127.0.0.1', r)); port = srv.address().port;

    const { createService } = require(path.join(N, 'service.js')), bin = path.join(N, 'tvh-player'), stub = path.join(N, '..', 'tvh-player', 'build', 'stub');
    if (!fs.existsSync(stub)) { console.log('(the player\'s stand-in libraries are not built here, native/tvh-player/build.sh: the rest is skipped)'); process.exit(bad ? 1 : 0); }
    const real = console.log; let printed = ''; console.log = (s) => { printed += s + '\n'; };
    const mkSvc = () => createService({ stateDir: path.join(D, 'state'), uid: null, leasePath: path.join(D, 'lease.json'), exit: false, pauseMs: 2500, videoPath: path.join(D, 'frames'),
        childEnv: { STR_SYSTEM_DNS: '1', STR_API: 'http://127.0.0.1:' + port + '/api/', STR_LINK: 'http://127.0.0.1:' + port + '/link/' },
        playerBin: fs.existsSync('/lib64/ld-linux-x86-64.so.2') ? '/lib64/ld-linux-x86-64.so.2' : bin, playerArgs: fs.existsSync('/lib64/ld-linux-x86-64.so.2') ? [bin] : undefined, playerEnv: { MGU_VIDEO_OFF: '1', MGU_AUDIO: 'null', LD_LIBRARY_PATH: stub } });
    fs.writeFileSync(path.join(D, 'lease.json'), '{"ip":"1.2.3.4","dns":[]}');
    const svc = mkSvc(), cmd = (m) => svc.command(m), pb = async () => (await cmd({ cmd: 'status' })).playback || {};
    svc.start();
    const say = (c, n, m) => { console.log = real; ok(c, n, m); console.log = (s) => { printed += s + '\n'; }; };

    /* ---------- signing in ---------- */
    await cmd({ cmd: 'link-start' });
    let s = await until(async () => { const x = await cmd({ cmd: 'status' }); return x.signin.code && x; }, 5000);
    say(s && s.signin.code === 'ABCD' && /link\.stremio\.com/.test(s.signin.link) && !s.account, 'sign-in: the code and its link');
    entered = true;
    s = await until(async () => { const x = await cmd({ cmd: 'status' }); return x.signin.profiles && x; }, 8000);
    say(s && s.signin.profiles.map((p) => p.name).join() === 'Aref,Laila' && !s.account, 'sign-in: two profiles to choose from');
    say(s && /avatars\/avatar-3\.png$/.test(s.signin.profiles[0].face) && /^https:\/\/gravatar\.com\/avatar\/(a1){32}\?/.test(s.signin.profiles[1].face), 'sign-in: each with its picture');
    const early = await cmd({ cmd: 'art', path: 'http://127.0.0.1:' + port + '/face.png', w: 30, h: 30 }); say(early.w === 30 && Buffer.from(early.img, 'base64').length === 3600, 'sign-in: a picture is made before a profile is opened', early.why);
    await cmd({ cmd: 'profile', id: 'p1' });
    s = await until(async () => { const x = await cmd({ cmd: 'status' }); return x.account && x.client.state === 'connected' && x; }, 8000);
    say(s && s.account.user === 'Aref' && !/MASTER|PROFILE-/.test(JSON.stringify(s)), 'sign-in: the profile\'s, and no key in the status');
    say((fs.statSync(path.join(D, 'state', 'account.json')).mode & 0o77) === 0, 'the sign-in\'s file is root\'s alone');

    /* ---------- the pages ---------- */
    const h = await cmd({ cmd: 'home' });
    say(h.deck && h.deck.length === 1 && h.deck[0].type === 'episode' && h.deck[0].index === 1 && h.deck[0].viewOffset === 20, 'home: the show goes on where the phone left it');
    say(h.sections.length === 3 && h.sections[2].title === 'Popular movies', 'home: the library and the add-on\'s catalog', h.sections.map((x) => x.title).join());
    const show = h.recent[0].key, seasons = (await cmd({ cmd: 'children', key: show })).items, eps = (await cmd({ cmd: 'children', key: seasons[0].key, of: show })).items;
    say(seasons.map((x) => x.title + ':' + x.leafCount).join() === 'Season 1:2,Season 2:1' && eps.map((x) => x.title).join() === 'Ep 1.1,Ep 1.2', 'a show: its seasons and episodes in order, none that is not out yet');
    const cat = await cmd({ cmd: 'section', key: h.sections[2].key }), found = await cmd({ cmd: 'search', q: 'fil' });
    say(cat.items.length === 1 && found.items.length === 1 && found.items[0].title === 'Film', 'a catalog and the search');
    const str = (await cmd({ cmd: 'streams', key: eps[0].key, quality: 'auto' })).items;
    say(str.length === 2 && !new RegExp(SECRET + '|http').test(JSON.stringify(str)), 'streams: two direct ones, no address told', str.map((x) => x.name).join(' | '));

    /* ---------- playing ---------- */
    cut = 1;
    await cmd({ cmd: 'play', key: eps[0].key, offset: 20 });
    let p = await until(async () => { const x = await pb(); return x.state === 'playing' && x.pos > 21 && x; }, 30000);
    say(p && p.item.title === 'Ep 1.1' && p.pos < 40, 'plays from 20 s: the broken first stream is passed over, a cut connection taken up again', p ? p.pos : JSON.stringify(await pb()));
    if (!p) { console.log = real; console.log(printed.slice(-3000)); }
    say(p && p.tracks.filter((t) => t.type === 'audio').length === 2 && p.audio === p.tracks.filter((t) => t.lang === 'eng' && t.type === 'audio')[0].i && p.tracks.filter((t) => t.codec === 'dts')[0].ok && !p.audioError, 'the English sound (DTS) is taken over the first, French one', p && JSON.stringify(p.sound || p.audio));
    p = await until(async () => { const x = await pb(); return x.subs && x.subs.length && x.next && x; }, 8000);
    say(p && p.subs.map((x) => x.name).join() === 'English,Arabic' && p.next.title === 'Ep 1.2', 'the add-on\'s subtitles and the next episode');
    await cmd({ cmd: 'subtitle', id: p.subs[0].id });
    p = await until(async () => { const x = await pb(); return x.cues.n === 1 && x; }, 5000);
    say(p && (await cmd({ cmd: 'cues', gen: p.cues.gen, from: 0 })).list[0][2] === 'From the add-on', 'an add-on\'s subtitles');
    const own = p.tracks.filter((t) => t.type === 'sub')[0];
    await cmd({ cmd: 'subtitle', id: String(own.i) });
    p = await until(async () => { const x = await pb(); return x.state === 'playing' && x.cues.n > 3 && x; }, 15000);
    const list = p ? (await cmd({ cmd: 'cues', gen: p.cues.gen, from: 0 })).list : [], on = list.filter((c) => Math.abs(c[0] - 30) < 0.05)[0];
    say(on && on[2] === 'Line 15' && Math.abs(on[1] - 31.5) < 0.05, 'the film\'s own subtitles, at their times', list.length + ' lines');
    { const b = fs.readFileSync(path.join(N, 'tvh-player')), src = fs.readFileSync(path.join(N, '..', 'tvh-player', 'src', 'player.cpp'), 'utf8'), miss = (src.match(/getenv\("(MGU_[A-Z_]+)"\)/g) || []).map((x) => x.slice(8, -2)).filter((x) => b.indexOf(x) < 0); say(!miss.length, 'the player that ships is built from this source', miss.join()); }
    await cmd({ cmd: 'pause' }); await wait(1200); const a = (await pb()).pos; await wait(1200); const b = await pb();
    say(b.state === 'paused' && Math.abs(b.pos - a) < 0.3, 'pause holds');
    const last = puts[puts.length - 1];
    say(last && last._id === 'tt1' && last.mine === 'kept' && last.state.video_id === 'tt1:1:1' && Math.abs(last.state.timeOffset / 1000 - a) < 1.5 && Math.abs(last.state.duration - 90000) < 50 && last.removed === false, 'the place is saved as Stremio does, the other fields kept', last && last.state.timeOffset);
    await cmd({ cmd: 'seek', pos: 80 }); await wait(2500); p = await pb(); say(p.state === 'paused' && p.pos >= 77 && p.pos <= 81, 'a skip while paused stays paused');
    await cmd({ cmd: 'resume' });
    p = await until(async () => { const x = await pb(); return x.state === 'ended' && x; }, 30000);
    say(!!p, 'plays to the end');
    const end = await until(() => puts.filter((x) => x.state.video_id === 'tt1:1:2')[0], 5000);
    say(end && end.state.timeOffset === 1, 'at the end the next episode waits in "continue watching"', end && end.state.watched);
    await cmd({ cmd: 'watched', key: eps[0].key, on: true });
    const e2 = (await cmd({ cmd: 'children', key: seasons[0].key, of: show })).items;
    say(e2[0].viewCount === 1 && e2[1].viewCount === 0, 'marked as watched, that one only');

    /* ---------- a film not in the library; signing out; nothing secret in the log ---------- */
    await cmd({ cmd: 'play', key: cat.items[0].key, offset: 0 });
    p = await until(async () => { const x = await pb(); return x.state === 'playing' && x.pos > 1 && x; }, 30000);
    await cmd({ cmd: 'stop' });
    const f = await until(() => lib.tt5, 5000);
    say(p && f && f.temp === true && f.removed === true && f.state.timeOffset > 500 && f.type === 'movie', 'a film not in the library: in "continue watching" only');
    say((await pb()).state === 'idle', 'stop');
    /* ---------- a connection too slow for the stream: the second dry spell brings a lighter one; the app gone: the film waits ---------- */
    lightly = true; slow = 9000; await cmd({ cmd: 'refresh' }); await wait(300);
    await cmd({ cmd: 'play', key: cat.items[0].key, offset: 0, quality: 'auto' });
    p = await until(async () => { const x = await pb(); return x.note && x; }, 45000); slow = 0;
    say(p && /lighter/.test(p.note.text) && /480p/.test(p.how), 'ran dry twice: a lighter stream takes over', p ? p.how + ' at ' + p.pos : JSON.stringify(await pb()).slice(0, 300));
    p = await until(async () => { const x = await pb(); return x.state === 'playing' && x; }, 20000); await wait(3800); const gone = svc.status().playback; say(gone.state === 'paused', 'the app gone for a while: the film pauses', gone.state);
    await cmd({ cmd: 'keep', key: cat.items[0].key, on: true }); say(lib.tt5.removed === false && lib.tt5.temp === false, 'added to the library'); await cmd({ cmd: 'forget', key: cat.items[0].key }); say(lib.tt5.state.timeOffset === 0, 'out of "continue watching"');
    const quick = await cmd({ cmd: 'home', kept: true }); say(quick.deck && quick.sections.length === 3, 'the last home page at once');
    await cmd({ cmd: 'signout' });
    s = await cmd({ cmd: 'status' });
    say(!s.account && !fs.existsSync(path.join(D, 'state', 'account.json')), 'signed out: the sign-in is deleted');
    say(!new RegExp(SECRET + '|MASTER|PROFILE-').test(printed + JSON.stringify(s)), 'no key and no add-on address in the log');
    svc.stop(0); srv.close(); console.log = real;
    if (bad) console.log(printed.slice(-5000));
    await wait(300);
    cp.spawnSync('rm', ['-rf', D]);
    console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { process.stdout.write(String(e && e.stack) + '\n'); process.exit(1); });
