'use strict';
/**
 * The Stremio app's pages (store.js, ui.js) off the car: every page drawn with made-up answers, its targets tapped as a finger would, what it then asks of the service.
 * Run: node -r ./tools/node8_shim.js test/stremio_app.test.js
 */
const path = require('path'), fs = require('fs'), R = path.join(__dirname, '..'), APP = path.join(R, 'apps', 'aref_stremio'), KIT = path.join(R, 'kit', 'runtime');
const record = require(path.join(KIT, 'record')), fonts = require(path.join(KIT, 'fonts')), FS = require(path.join(KIT, 'fullscreen'));
['cl_bold', 'cl_med'].forEach((n) => fonts.register(n, JSON.parse(fs.readFileSync(path.join(APP, 'data', 'fonts', n + '.json'), 'utf8'))));
const { createStore } = require(path.join(APP, 'store')), { createUi } = require(path.join(APP, 'ui')), DG = require(path.join(APP, 'drivegate'));
let bad = 0; const ok = (c, n, m) => { console.log((c ? 'ok   ' : 'FAIL ') + n + (m !== undefined ? '  (' + m + ')' : '')); if (!c) bad++; };
const tick = () => new Promise((r) => setTimeout(r, 15));
(async () => {
    const asked = [], st = { version: '0.1.0', uplink: { online: true }, account: null, client: { state: 'signed-out' }, signin: { asking: false, code: null, link: null, busy: false, error: null, profiles: null }, playback: null, log: [] };
    const movie = { key: 'm~movie~tt5', type: 'movie', title: 'A film', year: 2024, duration: 6000, viewOffset: 900, viewCount: 0, summary: 'Words.', genres: ['Drama'], rating: 7.1 };
    const ep = { key: 'e~series~tt1~tt1%3A1%3A2', type: 'episode', title: '', index: 2, parentIndex: 1, grandparentKey: 's~series~tt1', grandparentTitle: 'A show', viewOffset: 60, duration: 2700 };
    const streams = Array.from({ length: 14 }, (x, i) => ({ id: ('000000000000000' + i.toString(16)).slice(-16), name: '1080p  H.264  ' + i + ' GB', sub: 'x', cached: i !== 3 }));
    const ask = (m) => { asked.push(m); const r = { home: { sections: [{ key: 'lib~movie', title: 'My movies', type: 'movie', lib: true }, { key: 'lib~show', title: 'My shows', type: 'show', lib: true }].concat(Array.from({ length: 9 }, (x, i) => ({ key: 'cat~a~movie~' + i, title: 'Catalog ' + i, type: 'movie', from: 'Add-on' }))), deck: [ep], recent: [movie], label: 'My library' },
        section: { total: 1, start: 0, items: [movie] }, meta: { item: movie }, streams: { items: streams }, search: { items: [movie] }, children: { items: m.of ? [ep] : [{ key: 'n~series~tt1~1', type: 'season', title: 'Season 1', index: 1, leafCount: 2, viewedLeafCount: 2 }, { key: 'n~series~tt1~2', type: 'season', title: 'Season 2', index: 2, leafCount: 2, viewedLeafCount: 0, now: true }] },
        cues: { gen: 3, from: m.from, list: [[10, 12, 'First'], [13, 15, 'Second']].slice(m.from || 0) }, art: { none: true } }[m.cmd]; return Promise.resolve(JSON.parse(JSON.stringify(r || st))); };
    const vals = { quality: 'auto', autoplay: true }, S = createStore({ ask, settings: { get: (k) => vals[k] }, setImage() {} });
    const gate = DG.createGate(), consent = DG.createConsent('/tmp/stremio-consent-' + process.pid + '.json'); let kmh = 0, stage = 'P', motion = false;
    const feed = () => { gate.speed({ speedVehicleCentreOfGravity: kmh * 64 }); gate.stage(stage); };
    const videos = [], texts = []; let last;
    const ui = createUi({ S, B: { font: 'cl_bold', literal: true }, M: { font: 'cl_med', literal: true }, btn: (cv, k, x, y, w, h, fn, r) => FS.button(cv, k, x, y, w, h, fn, { r: r != null ? r : 16, slop: 4 }),
        env: { W: 1600, VID: 7, version: 't', videoReady: () => true, pictureAllowed: () => { feed(); return DG.pictureAllowed(gate, motion, consent); }, parked: () => gate.parked(), parkedWhy: () => gate.why(), audio: () => ({ connected: true }) } });
    const draw = () => { const cv = new record.Recorder(1600, 520, { textScale: 1.165 }); cv.place = { x: 0, y: 0, w: 1920, h: 720, full: true, scale: 1.165, ox: 70, oy: 51, extra: 49 }; cv.own = true; cv.extra = 49; cv.chrome = null; cv.pictures = 'blend'; videos.length = 0; texts.length = 0;
        const t0 = cv.text.bind(cv); cv.text = function (s) { texts.push(String(s)); return t0.apply(null, arguments); }; cv.video = function (id, x, y, w, h) { videos.push([x, y, w, h]); return this; };
        const A = FS.area(cv); if (S.page === 'player') ui.drawPlayer(cv, A, 569); else ui.draw(cv, A, 569, { accept() {}, decline() {} }); last = cv.targets.slice(); return last; };
    const tap = (k) => { draw(); const t = last.filter((x) => x.key === k)[0]; if (!t) throw new Error('no target ' + k + ' on ' + S.page + ': ' + last.map((x) => x.key).join(' ')); t.run(); };
    const sent = (c) => asked.filter((m) => m.cmd === c).pop();

    await S.poll(); tap('ln_get'); await tick(); ok(!!sent('link-start'), 'sign-in: a code is asked for');
    st.signin.code = 'ABCD'; st.signin.link = 'https://link.stremio.com/ABCD'; await S.poll(); draw(); ok(['A', 'B', 'C', 'D'].every((c) => texts.indexOf(c) >= 0), 'sign-in: the code is on the screen');
    st.signin.code = null; st.signin.profiles = [{ id: 'p1', name: 'Aref' }, { id: 'p2', name: 'Laila' }]; await S.poll(); tap('who_p1'); await tick(); ok(sent('profile').id === 'p1', 'who watches: the one tapped');
    st.signin.profiles = null; st.account = { user: 'Aref', several: true }; st.client = { state: 'connected' }; await S.poll(); await tick(); S.toast = null;
    draw(); ok(S.page === 'home' && texts.indexOf('S1 E2') < 0 && texts.some((t) => /^S1 E2/.test(t)), 'home: the episode to go on with');
    tap('deck_' + ep.key); await tick(); ok(sent('play').offset === 60 && sent('play').stream === null && S.page === 'player', 'home: a tap goes on where it was');
    S.back(); tap('rail_more'); draw(); ok(S.picker && S.picker.rows.length === 7, 'more: the other catalogs'); tap('pk_0'); await tick(); ok(S.page === 'library' && sent('section').key === 'cat~a~movie~2', 'a catalog opens');
    draw(); ok(!last.some((t) => t.key === 'lib_sort'), 'a catalog has no sorting of its own');
    tap('li_' + movie.key); await tick(); tap('d_stream'); draw(); const n = last.filter((t) => /^pk_\d/.test(t.key)).length;
    ok(S.picker.rows.length === 14 && n < 14 && ui.scroll(400), 'streams: more than fit, and the list moves', n + ' shown'); draw(); const k = last.filter((t) => /^pk_\d/.test(t.key) && t.key !== 'pk_0')[2].key; tap(k); const id = streams[Number(k.slice(3))].id;
    tap('d_resume'); await tick(); ok(sent('play').stream === id && sent('play').offset === 900, 'the stream chosen is the one that plays', k);
    st.playback = { state: 'playing', item: movie, pos: 10.5, posAt: Date.now(), duration: 6000, video: { w: 1920, h: 1080 }, tracks: [{ i: 1, type: 'audio', codec: 'ac3', lang: 'eng', title: '', ch: 6, ok: true }, { i: 2, type: 'audio', codec: 'dts', lang: 'fre', title: '', ch: 2, ok: true }, { i: 3, type: 'sub', codec: 'subrip', lang: 'eng', title: '', ok: true }], audio: 1, subs: [{ id: 'x0', lang: 'ara', name: 'Arabic' }], subtitle: '3', cues: { gen: 3, n: 2 }, how: '1080p', ahead: 60 };
    await S.poll(); await tick(); draw(); ok(videos.length === 1 && videos[0].join() === '0,0,1600,569' && texts.indexOf('First') >= 0, 'player: the picture, and the line on now');
    tap('p_fill'); draw(); ok(videos[0][3] === 900 && videos[0][1] === Math.round((569 - 900) / 2), 'player: fill cuts above and below', videos[0].join()); tap('p_fill');
    tap('p_audio'); tap('pk_1'); await tick(); ok(sent('audio').i === 2, 'player: another sound');
    S.overlayUntil = Date.now() + 9000; tap('p_subs'); tap('pk_2'); await tick(); ok(sent('subtitle').id === 'x0', 'player: an add-on\'s subtitles');
    S.overlayUntil = Date.now() + 9000; tap('p_subs'); tap('pk_0'); await tick(); ok(sent('subtitle').id === null, 'player: subtitles off');
    kmh = 50; stage = 'D'; draw(); ok(videos.length === 0 && texts.indexOf('First') < 0 && texts.some((t) => /picture is off while driving/.test(t)), 'driving: no picture and no subtitles, the sound plays on');
    motion = true; draw(); ok(videos.length === 0, 'driving: the setting alone is not enough'); consent.accept(); draw(); ok(videos.length === 1, 'driving: a passenger, once the disclaimer was accepted'); consent.clear(); kmh = 0; stage = 'P';
    st.playback = Object.assign({}, st.playback, { state: 'ended', next: { key: ep.key, title: 'Two', index: 2, parentIndex: 1 } }); await S.poll(); S.nextAt = Date.now() - 1; await S.poll(); await tick(); ok(sent('play').key === ep.key && sent('play').offset === 0, 'the next episode plays by itself');
    S.back(); S.openShow('s~series~tt1', 'A show'); await tick(); ok(S.show.sel === 1, 'a show opens at the season he is in');
    S.top('home'); tap('rail_who'); await tick(); await tick(); ok(!!sent('profile-choose'), 'another profile');
    st.client = { state: 'error', error: 'No internet' }; st.uplink.online = false; S.page = 'home'; await S.poll(); draw(); ok(texts.some((t) => /No internet/.test(t)), 'offline is said');
    console.log(bad ? bad + ' FAILED' : 'all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log(e.stack); process.exit(1); });
