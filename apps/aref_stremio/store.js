'use strict';
/**
 * store.js - what the app knows and does, without a screen: the service's status, the pages and where each one is,
 * the lists it has asked for (kept a few minutes), the posters, and the actions (sign in, open, play, skip...).
 * ui.js draws it; main.js wires it to the head unit. Nothing here needs the car: the tests drive it.
 *
 *   const S = createStore({ ask, setImage, settings, now, log });
 *     ask(m, timeoutMs)  -> Promise: one question to the Stremio service (svc.js)
 *     setImage(id, w, h, rgba)  the kit's record.setImage (a poster's pixels under a picture id)
 *     settings.get(key)  the app's settings (quality, autoplay)
 *
 * Pages: link (sign in), home, library, show, detail, search, player, consent (the passenger disclaimer).
 * S.page is the one shown; S.back() goes to the one before it (true when it did).
 * Signing in (the page "link"), S.signStep(): "quick" (Stremio's link: a QR code and a code, opened on a phone) then "profiles" (who watches).
 * (Made from Drivefin's store.js, clucraft/jellyfin-idrive, MIT: see NOTICE.)
 *
 * Node 8 only: no ?. ?? object spread, class fields or optional catch binding.
 */
const KB = require('./keyboard');

const PLAYING = ['loading', 'playing', 'buffering'];
// the pictures' sizes: as drawn (w, h, the corners' radius r), and in pixels (pw, ph: the page is drawn 1.165 times as large)
const size_ = (w, h, r) => ({ w, h, r, pw: Math.round(w * 1.165), ph: Math.round(h * 1.165) });
const POSTER = { grid: size_(146, 219, 12), detail: size_(260, 390, 16), wide: size_(304, 171, 14), still: size_(176, 99, 12), small: size_(52, 78, 7), face: size_(190, 190, 95), mini: size_(30, 30, 15) };
/** round corners in a picture's own pixels: towards black, which is the page (whole pixels: every renderer shows them alike) */
function roundOff(px, w, h, r) {
    const n = Math.ceil(r);
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
        const k = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(r - x - 0.5, r - y - 0.5)));
        if (k >= 1) continue;
        [[x, y], [w - 1 - x, y], [x, h - 1 - y], [w - 1 - x, h - 1 - y]].forEach((q) => { const i = (q[1] * w + q[0]) * 4; for (let c = 0; c < 3; c++) px[i + c] = Math.round(px[i + c] * k); });
    }
}
/** the wide picture's soft edges, the same way: dark to the left, under the words, and at its foot */
function soften(px, w, h) {
    const ease = (v) => { v = Math.max(0, Math.min(1, v)); return v * v * (3 - 2 * v); }, fx = [];
    for (let x = 0; x < w; x++) fx.push(0.9 * ease((x / w - 0.02) / 0.68));
    for (let y = 0; y < h; y++) {
        const fy = ease((1 - y / h) / 0.5);
        for (let x = 0; x < w; x++) {
            // (a grain of under one step: no bands in the dark part)
            const k = fx[x] * fy, g = ((x * 7 + y * 13) % 16) / 16, i = (y * w + x) * 4;
            px[i] = px[i] * k + g; px[i + 1] = px[i + 1] * k + g; px[i + 2] = px[i + 2] * k + g;
        }
    }
}
const SLOTS = 44, SLOT_ID0 = 200;     // mgu-render: 64 pictures per app at most, the kit's own among them
const HOME_MS = 3 * 60000, LIST_MS = 5 * 60000;
const PAGE_SIZE = 60;
const SORTS = [['title', 'A - Z'], ['added', 'Recently added'], ['year', 'Newest'], ['viewed', 'Last watched']];
const OVERLAY_MS = 6000;
const NEXT_S = 10;

function createStore(o) {
    const ask = o.ask, now = o.now || Date.now, log = o.log || { info() {}, warn() {} };
    const setImage = o.setImage || (() => {});
    const settings = o.settings || { get: () => undefined };

    const S = {
        st: null, svcErr: null, svcErrCode: null, statusAt: 0,
        page: 'link', stack: [], toast: null,
        home: { at: 0, loading: false, error: null, sections: [], deck: [], recent: [], label: 'My library' },
        cues: { gen: 0, list: [], busy: false }, subShift: 0, noteAt: 0, vol: null, awayPaused: false,
        lib: null,          // { key, type, title, sort, unwatched, total, items, loading, error, scroll, at }
        show: null,         // { key, item, seasons, sel, episodes: { seasonKey: { items, loading, error } }, loading, error, scroll }
        detail: null,       // { key, item, loading, error, subtitle (a track's id, or null: none) }
        search: { field: KB.makeField('', { max: 60 }), kb: new KB.Keyboard('abc'), q: '', results: null, loading: false, error: null, scroll: 0, timer: null },
        picker: null,       // { title, rows: [{ label, on, run }] }
        overlayUntil: 0, seekTo: null, nextAt: 0, nextFor: null, playFrom: null,
        consentAsk: false,
    };

    /* ---------- the service ---------- */
    const pb = () => (S.st && S.st.playback) || null;
    const signedIn = () => !!(S.st && S.st.account);
    const clientState = () => (S.st && S.st.client && S.st.client.state) || null;
    const connected = () => signedIn() && clientState() === 'connected';
    const playing = () => { const p = pb(); return !!(p && PLAYING.indexOf(p.state) >= 0); };
    const active = () => { const p = pb(); return !!(p && p.state && p.state !== 'idle' && p.item); };
    const say = (text, ms) => { S.toast = { text: String(text), until: now() + (ms || 3000) }; };

    let polling = false;
    async function poll() {
        if (polling) return;
        polling = true;
        try {
            const was = connected(), wasState = pb() ? pb().state : null;
            S.st = await ask({ cmd: 'status' });
            S.statusAt = now();
            S.svcErr = null; S.svcErrCode = null;
            const p = pb();
            // signed out, or the sign-in refused: the sign-in page; signed in again: home
            if (!signedIn() || clientState() === 'refused') { if (S.page !== 'link') { S.page = 'link'; S.stack = []; } }
            else if (S.page === 'link') {
                S.page = 'home'; S.stack = [];
                say('Signed in' + (S.st.account.user ? ' as ' + S.st.account.user : ''));
            }
            if (connected() && !was) loadHome(true);
            if (p && p.cues) syncCues(p);
            if (p && p.note && p.note.at > S.noteAt) { S.noteAt = p.note.at; say(p.note.text, 5000); }
            if (S.seekTo !== null && !S.seekTo.hold && p && (p.state === 'playing' || p.state === 'error' || p.state === 'idle') && Math.abs(p.pos - S.seekTo.pos) < 30) S.seekTo = null;
            if (S.seekTo !== null && now() - S.seekTo.at > 20000) S.seekTo = null;
            // the film ended: the next episode by itself after a count, when there is one and the owner wants it
            if (p && p.state === 'ended' && wasState && wasState !== 'ended') {
                invalidate();
                if (p.next && settings.get('autoplay') !== false) { S.nextAt = now() + NEXT_S * 1000; S.nextFor = p.next.key; }
                S.overlayUntil = now() + 3600000;
            }
            if (S.nextAt && p && p.state === 'ended' && p.next && p.next.key === S.nextFor && now() >= S.nextAt) { S.nextAt = 0; play({ key: p.next.key, type: 'episode' }, 0); }
            if (S.nextAt && (!p || p.state !== 'ended')) S.nextAt = 0;
        } catch (e) {
            S.svcErr = e.message; S.svcErrCode = e.code || null;
        }
        polling = false;
    }
    /** the subtitle lines the service knows: fetched when there are more, or other ones */
    function syncCues(p) {
        const c = S.cues;
        if (c.gen !== p.cues.gen) { c.gen = p.cues.gen; c.list = []; }
        if (c.busy || p.cues.n <= c.list.length) return;
        c.busy = true;
        ask({ cmd: 'cues', gen: c.gen, from: c.list.length }, 10000).then((r) => {
            c.busy = false;
            if (!r || !r.list || r.gen !== c.gen || r.from !== c.list.length) return;
            c.list = c.list.concat(r.list);
        }, () => { c.busy = false; });
    }
    /** the line on at t, or null */
    function cueAt(t0) {
        const t = t0 - S.subShift;
        const l = S.cues.list;
        for (let i = l.length - 1; i >= 0; i--) if (l[i][0] <= t && t < l[i][1]) return l[i][2];
        return null;
    }
    const send = (m, t) => ask(m, t).then((r) => { if (r && r.version) { S.st = r; S.statusAt = now(); } return r; });
    const quiet = (p) => p.then(() => {}, (e) => say(e.message));

    /* ---------- pages ---------- */
    function go(page) { if (S.page !== page) { if (S.page !== 'player' && S.page !== 'link' && S.page !== 'consent') S.stack.push(S.page); S.page = page; S.picker = null; } }
    function top(page) { S.stack = []; S.page = page; S.picker = null; }
    /** the page before this one; false when there is none (the HMI then closes the app's screen) */
    function back() {
        if (S.picker) { S.picker = null; return true; }
        if (S.page === 'consent') return true;      // answered with its own two buttons
        if (S.page === 'player') { S.page = S.stack.length ? S.stack[S.stack.length - 1] : 'home'; if (S.stack.length) S.stack.pop(); if (S.page === 'detail' && S.detail) loadDetail(S.detail.key, true); return true; }
        if (!S.stack.length) { if (S.page !== 'home' && S.page !== 'link') { S.page = 'home'; return true; } return false; }
        S.page = S.stack.pop();
        return true;
    }
    function invalidate() { S.home.at = 0; if (S.lib) S.lib.at = 0; }

    /* ---------- home ---------- */
    function loadHome(force) {
        const h = S.home;
        if (h.loading || !connected() || (!force && h.at && now() - h.at < HOME_MS)) return;
        h.loading = true;
        // the last home page stands there at once, while the new one is asked for
        if (!h.at && !h.sections.length) ask({ cmd: 'home', kept: true }, 5000).then((r) => { if (r && !r.none && !h.at && (r.sections || []).length) { h.sections = r.sections; h.deck = r.deck || []; h.recent = r.recent || []; h.label = r.label || h.label; } }, () => {});
        ask({ cmd: 'home' }, 45000).then((r) => {
            h.loading = false; h.at = now();
            h.error = r.error || null;
            if (!r.error || (r.sections && r.sections.length)) { h.label = r.label || 'My library'; h.sections = r.sections || []; h.deck = r.deck || []; h.recent = r.recent || []; }
        }, (e) => { h.loading = false; h.at = now() - HOME_MS + 15000; h.error = e.message; });
    }

    /* ---------- a library ---------- */
    function openLibrary(sec) {
        if (!S.lib || S.lib.key !== sec.key) S.lib = { key: sec.key, type: sec.type, title: sec.title, lib: !!sec.lib, sort: 'added', unwatched: false, total: null, items: [], loading: false, error: null, scroll: 0, at: 0 };
        top('library');
        if (!S.lib.at || now() - S.lib.at > LIST_MS) reloadLibrary();
    }
    function reloadLibrary() { const l = S.lib; if (!l) return; l.items = []; l.total = null; l.scroll = 0; l.error = null; l.gen = (l.gen || 0) + 1; l.loading = false; libMore(); }
    function libMore() {
        const l = S.lib;
        if (!l || l.loading || (l.total !== null && l.items.length >= l.total)) return;
        l.loading = true;
        const gen = l.gen || 0;
        ask({ cmd: 'section', key: l.key, type: l.type, sort: l.sort, unwatched: l.unwatched, start: l.items.length, size: PAGE_SIZE }, 45000).then((r) => {
            if (S.lib !== l || (l.gen || 0) !== gen) return;
            l.loading = false; l.at = now();
            if (r.error) { l.error = r.error; if (l.total === null) l.total = l.items.length; return; }
            l.error = null;
            l.items = l.items.concat(r.items || []);
            l.total = Math.max(r.total || 0, l.items.length);
            if (!(r.items || []).length) l.total = l.items.length;
        }, (e) => { if (S.lib === l && (l.gen || 0) === gen) { l.loading = false; l.error = e.message; if (l.total === null) l.total = l.items.length; } });
    }
    function setSort(sort) { if (S.lib && S.lib.sort !== sort) { S.lib.sort = sort; reloadLibrary(); } }
    function toggleUnwatched() { if (S.lib) { S.lib.unwatched = !S.lib.unwatched; reloadLibrary(); } }

    /* ---------- a show: its seasons and their episodes ---------- */
    function openShow(key, title, seasonKey) {
        const sh = S.show = { key: String(key), title: title || '', seasons: [], sel: 0, episodes: {}, loading: true, error: null, scroll: 0, want: seasonKey || null };
        go('show');
        ask({ cmd: 'children', key: sh.key }, 45000).then((r) => {
            if (S.show !== sh) return;
            sh.loading = false;
            if (r.error) { sh.error = r.error; return; }
            sh.seasons = (r.items || []).filter((x) => x.type === 'season');
            if (!sh.title && sh.seasons[0]) sh.title = sh.seasons[0].parentTitle || '';
            // the season asked for, else the first with something left to watch, else the first
            let i = sh.want ? sh.seasons.findIndex((x) => x.key === sh.want) : -1;
            if (i < 0) i = sh.seasons.findIndex((x) => x.now);       // (where he is in it)
            if (i < 0) i = sh.seasons.findIndex((x) => x.index > 0 && (x.viewedLeafCount || 0) < (x.leafCount || 0));
            selectSeason(Math.max(0, i));
        }, (e) => { if (S.show === sh) { sh.loading = false; sh.error = e.message; } });
    }
    function selectSeason(i) {
        const sh = S.show;
        if (!sh || !sh.seasons[i]) return;
        sh.sel = i; sh.scroll = 0;
        const sk = sh.seasons[i].key;
        const e = sh.episodes[sk];
        if (e && (e.loading || (e.items && now() - e.at < LIST_MS))) return;
        const slot = sh.episodes[sk] = { items: (e && e.items) || null, loading: true, error: null, at: 0 };
        ask({ cmd: 'children', key: sk, of: sh.key }, 45000).then((r) => {
            slot.loading = false; slot.at = now();
            if (r.error) slot.error = r.error; else slot.items = (r.items || []).filter((x) => x.type === 'episode');
        }, (err) => { slot.loading = false; slot.error = err.message; });
    }

    /* ---------- one film or episode ---------- */
    function loadDetail(key, keep) {
        const d = keep && S.detail && S.detail.key === String(key) ? S.detail : (S.detail = { key: String(key), item: null, loading: true, error: null, subtitle: null, busy: false, streams: null, streamsError: null, sel: null });
        d.loading = !d.item;
        if (!keep || !d.streams) loadStreams(d);
        ask({ cmd: 'meta', key: d.key }, 30000).then((r) => {
            if (S.detail !== d) return;
            d.loading = false;
            if (r.error || !r.item) { if (!d.item) d.error = r.error || 'not found'; return; }
            // (asked again after the film: the sound chosen on this page stays chosen)
            const was = keep && d.item ? (((d.item.media || [])[0] || { audio: [] }).audio.filter((a) => a.selected)[0] || null) : null;
            d.item = r.item; d.error = null;
            const m = (r.item.media || [])[0];
            if (was && m && m.audio.some((a) => a.id === was.id)) m.audio.forEach((a) => { a.selected = a.id === was.id; });
        }, (e) => { if (S.detail === d) { d.loading = false; if (!d.item) d.error = e.message; } });
    }
    /** what the add-ons offer for it: the best first; the first is what plays unless another is chosen */
    function loadStreams(d) {
        d.streams = null; d.streamsError = null;
        const mine = d.ask = (d.ask || 0) + 1;
        ask({ cmd: 'streams', key: d.key, quality: String(settings.get('quality') || 'auto') }, 50000).then((r) => {
            if (S.detail !== d || d.ask !== mine) return;
            d.streams = r.items || []; d.streamsError = r.error || null;
        }, (e) => { if (S.detail === d && d.ask === mine) { d.streams = []; d.streamsError = e.message; } });
    }
    function chooseStream() {
        const d = S.detail;
        if (!d) return;
        if (!d.streams || !d.streams.length) { if (d.streams) loadStreams(d); return; }
        const on = d.sel || d.streams[0].id;
        S.picker = { title: 'Choose a stream', scroll: 0, wide: true, rows: d.streams.map((s, i) => ({ label: (i === 0 ? 'Best:  ' : '') + s.name + (s.cached ? '' : '   (not ready yet)'), sub: s.sub, on: s.id === on, run: () => { S.picker = null; d.sel = s.id; } })) };
    }
    /** in his Stremio library, or out of it */
    function keepIn(it) {
        const on = !it.inLib;
        quiet(ask({ cmd: 'keep', key: it.key, on }, 20000).then((r) => { if (r && r.error) throw new Error(r.error); it.inLib = on; invalidate(); say(on ? 'Added to your library' : 'Taken out of your library'); }));
    }
    /** out of "continue watching" */
    function forgetPlace(it) {
        quiet(ask({ cmd: 'forget', key: it.key }, 20000).then((r) => { if (r && r.error) throw new Error(r.error); it.viewOffset = 0; S.home.deck = S.home.deck.filter((x) => x.key !== it.key); invalidate(); say('Taken out of Continue watching'); }));
    }
    /** what a tap on a poster or a row opens */
    function open(it) {
        if (!it) return;
        if (it.type === 'show') openShow(it.key, it.title);
        else if (it.type === 'season') openShow(it.parentKey, it.parentTitle, it.key);
        else if (it.type === 'movie' || it.type === 'episode') { loadDetail(it.key); go('detail'); }
    }
    function markWatched(it, on) {
        if (!it) return;
        quiet(ask({ cmd: 'watched', key: it.key, on }, 20000).then((r) => {
            if (r && r.error) throw new Error(r.error);
            it.viewCount = on ? Math.max(1, it.viewCount || 0) : 0; it.viewOffset = 0;
            invalidate();
            say(on ? 'Marked as watched' : 'Marked as unwatched');
        }));
    }
    /** the sound tracks of the film that plays */
    function chooseAudio() {
        const p = pb();
        if (!p || !p.tracks) return;
        const l = p.tracks.filter((t) => t.type === 'audio' && t.ok);
        S.picker = { title: 'Sound', scroll: 0, rows: l.map((t) => ({ label: [lang(t.lang), t.title, t.codec.toUpperCase().replace('EAC3', 'DOLBY+').replace('AC3', 'DOLBY'), t.ch > 2 ? (t.ch - 1) + '.1' : ''].filter(Boolean).join('   '), on: t.i === p.audio, run: () => { S.picker = null; quiet(send({ cmd: 'audio', i: t.i })); } })) };
    }
    /** subtitles: the film's own text ones, then the add-ons' */
    function chooseSubtitles() {
        const p = pb();
        if (!p || !p.tracks) return;
        const pick = (id) => () => { S.picker = null; quiet(send({ cmd: 'subtitle', id })); };
        S.picker = { title: 'Subtitles', scroll: 0, rows: [{ label: 'Off', on: p.subtitle === null, run: pick(null) }].concat(p.subtitle !== null ? [{ label: 'Size and timing...', run: subtitleLook }] : [])
            .concat(p.tracks.filter((t) => t.type === 'sub' && t.ok).map((t) => ({ label: [lang(t.lang), t.title].filter(Boolean).join('   '), sub: 'In the film', on: p.subtitle === String(t.i), run: pick(String(t.i)) })))
            .concat((p.subs || []).map((x) => ({ label: x.name, sub: 'From your add-ons', on: p.subtitle === x.id, run: pick(x.id) }))) };
    }
    const SIZES = [['small', 'Small'], ['normal', 'Normal'], ['large', 'Large']];
    /** how the subtitles look and when they come */
    function subtitleLook() {
        const sh = (d) => () => { S.subShift = Math.round((S.subShift + d) * 4) / 4; subtitleLook(); };
        S.picker = { title: 'Subtitle size and timing', scroll: 0, rows: SIZES.map((z) => ({ label: z[1], on: (settings.get('subsize') || 'normal') === z[0], run: () => { if (settings.set) settings.set('subsize', z[0]); S.picker = null; } }))
            .concat([{ label: 'Show them earlier', sub: 'Now: ' + (S.subShift ? (S.subShift > 0 ? S.subShift + ' s later' : -S.subShift + ' s earlier') : 'as they are'), run: sh(-0.25) }, { label: 'Show them later', sub: 'A quarter of a second a tap', run: sh(0.25) }]) };
    }
    /** how the picture fills the screen: auto (a wide film fills it, the rest is whole), fit, fill, zoom (fill and a third closer: black bars inside the film go too) */
    const VIEWS = [['auto', 'Automatic'], ['fit', 'Whole picture'], ['fill', 'Fill the screen'], ['zoom', 'Zoom in more']];
    const view = () => { const v = settings.get('view'); return VIEWS.some((x) => x[0] === v) ? v : 'auto'; };
    function nextView() {
        const i = VIEWS.findIndex((x) => x[0] === view()), n = VIEWS[(i + 1) % VIEWS.length];
        if (settings.set) settings.set('view', n[0]);
        S.overlayUntil = now() + OVERLAY_MS; say(n[1], 1500);
    }
    /** the app is left (another app, the map, the car's own menu): the film pauses, picture and sound; it waits there */
    function away() {
        if (!playing()) return;
        S.awayPaused = true; S.nextAt = 0;
        quiet(send({ cmd: 'pause' }));
    }
    const LANG = { eng: 'English', en: 'English', fre: 'French', fra: 'French', spa: 'Spanish', ger: 'German', deu: 'German', ita: 'Italian', jpn: 'Japanese', kor: 'Korean', ara: 'Arabic', hin: 'Hindi', por: 'Portuguese', rus: 'Russian', tur: 'Turkish', chi: 'Chinese', zho: 'Chinese', per: 'Persian', fas: 'Persian', pus: 'Pashto', urd: 'Urdu' };
    const lang = (l) => LANG[String(l || '').toLowerCase()] || (l && l !== 'und' ? String(l).toUpperCase() : 'Unknown language');

    /* ---------- playing ---------- */
    function play(it, offset) {
        if (!it) return;
        // from its own page: the stream chosen there; from anywhere else the service takes the best one
        const d = S.detail && S.detail.key === String(it.key) ? S.detail : null;
        S.playFrom = S.page === 'player' ? S.playFrom : S.page;
        if (S.page !== 'player') { S.stack.push(S.page); S.page = 'player'; }
        S.picker = null; S.nextAt = 0; S.seekTo = null;
        S.overlayUntil = now() + OVERLAY_MS;
        S.cues = { gen: 0, list: [], busy: false }; S.subShift = 0;
        quiet(send({ cmd: 'play', key: String(it.key), offset: offset == null ? null : Math.max(0, Number(offset) || 0), quality: String(settings.get('quality') || 'auto'), stream: d && d.sel ? d.sel : null }));
    }
    function pauseResume() {
        const p = pb();
        if (!p) return;
        S.overlayUntil = now() + OVERLAY_MS;
        if (p.state === 'paused' || p.state === 'error' || p.state === 'ended') { S.nextAt = 0; quiet(send({ cmd: 'resume' })); }
        else if (playing()) quiet(send({ cmd: 'pause' }));
    }
    /** where the film is, between two answers of the service (it moves on while it plays) */
    function position() {
        const p = pb();
        if (!p) return 0;
        if (S.seekTo !== null) return S.seekTo.pos;
        let t = p.pos || 0;
        if (p.state === 'playing') t += Math.max(0, Math.min(3, (now() - (p.posAt || S.statusAt)) / 1000));
        return p.duration ? Math.min(p.duration, t) : t;
    }
    function seek(pos) {
        const p = pb();
        if (!p || !p.item || p.state === 'idle') return;
        const t = Math.max(0, Math.min(p.duration ? p.duration - 5 : pos, pos));
        S.seekTo = { pos: t, at: now() };
        S.overlayUntil = now() + OVERLAY_MS;
        S.nextAt = 0;
        quiet(send({ cmd: 'seek', pos: Math.floor(t) }));
    }
    const skip = (d) => seek(position() + d);
    function stop() {
        S.nextAt = 0; S.seekTo = null;
        quiet(send({ cmd: 'stop' }));
        invalidate();
        if (S.page === 'player') back();
    }
    function playNext() { const p = pb(); if (p && p.next) play({ key: p.next.key, type: 'episode' }, 0); }
    function cancelNext() { S.nextAt = 0; }

    /* ---------- search ---------- */
    function runSearch() {
        const s = S.search, q = s.field.value.trim();
        clearTimeout(s.timer); s.timer = null;
        if (q.length < 2) { s.results = null; s.q = ''; s.loading = false; return; }
        if (q === s.q && (s.results || s.loading)) return;
        s.q = q; s.loading = true; s.error = null; s.scroll = 0;
        ask({ cmd: 'search', q }, 45000).then((r) => {
            if (s.q !== q) return;
            s.loading = false;
            if (r.error) { s.error = r.error; s.results = []; } else s.results = r.items || [];
        }, (e) => { if (s.q === q) { s.loading = false; s.error = e.message; s.results = []; } });
    }
    /** a key of the on-screen keyboard: typed into the search field; the search runs a moment after the last one */
    function key(id) {
        const s = S.search;
        const r = s.kb.apply(id, s.field);
        if (r.action === 'enter') { runSearch(); return; }
        if (r.edited) { clearTimeout(s.timer); s.timer = setTimeout(runSearch, 900); if (s.timer.unref) s.timer.unref(); }
    }

    /* ---------- posters: made by the service, kept in the renderer's picture slots ---------- */
    const arts = {};           // key "path|w" -> { id, at } | { none } | { loading }
    const slotUse = [];        // slot -> key (the least recently drawn is reused)
    const artQueue = [];
    let artBusy = 0;
    /** the picture id of poster `path` at `size`, or null while it is being made (ask again next frame) */
    function art(path, size) {
        if (!path) return null;
        const k = path + '|' + size.pw;
        const e = arts[k];
        if (e) { if (e.id != null) { e.at = now(); return e.id; } if (e.none && now() > e.until) delete arts[k]; return null; }
        arts[k] = { loading: true };
        artQueue.push({ path, size, k });
        pumpArt();
        return null;
    }
    /** a wide picture for a title of "continue watching", whose library entry has only a poster: by its IMDb number, from where Stremio's own pictures come; else null */
    function wide(it) {
        if (it.art) return it.art;
        const m = /~(tt\d+)(~|$)/.exec(it.key || '');
        return m ? 'https://images.metahub.space/background/medium/' + m[1] + '/img' : null;
    }
    /** a title's wide picture behind its page: one place for it, whichever title is open (each is 2 MB; the renderer's room for pictures is small) */
    const BACK_ID = SLOT_ID0 - 1, back_ = { path: null, have: null };
    function backdrop(path, w, h) {
        if (!path) return null;
        if (back_.path !== path) {
            back_.path = path; back_.have = null;
            ask({ cmd: 'art', path, w, h }, 40000).then((r) => {
                if (back_.path !== path || !r || !r.img) return;
                const rgba = Buffer.from(r.img, 'base64');
                if (r.w === w && r.h === h && rgba.length === w * h * 4) { soften(rgba, w, h); setImage(BACK_ID, w, h, rgba); back_.have = path; }
            }).then(() => {}, () => { if (back_.path === path) back_.path = null; });
        }
        return back_.have === path ? BACK_ID : null;
    }
    function pumpArt() {
        while (artBusy < 2 && artQueue.length) {
            const q = artQueue.pop();           // the newest first: what is on screen now
            artBusy++;
            ask({ cmd: 'art', path: q.path, w: q.size.pw, h: q.size.ph }, 40000).then((r) => {
                if (!r || !r.img || r.w !== q.size.pw || r.h !== q.size.ph) { arts[q.k] = { none: true, until: now() + 120000 }; return; }
                const rgba = Buffer.from(r.img, 'base64');
                if (rgba.length !== r.w * r.h * 4) { arts[q.k] = { none: true, until: now() + 120000 }; return; }
                let slot = slotUse.length < SLOTS ? slotUse.length : -1;
                if (slot < 0) {
                    let oldest = Infinity;
                    slotUse.forEach((kk, i) => { const e = arts[kk]; const at = (e && e.at) || 0; if (at < oldest) { oldest = at; slot = i; } });
                    delete arts[slotUse[slot]];
                }
                slotUse[slot] = q.k;
                roundOff(rgba, r.w, r.h, q.size.r * 1.165);
                setImage(SLOT_ID0 + slot, r.w, r.h, rgba);
                arts[q.k] = { id: SLOT_ID0 + slot, at: now() };
            }).then(() => {}, () => { arts[q.k] = { none: true, until: now() + 30000 }; }).then(() => { artBusy--; pumpArt(); });
        }
        // what scrolled away before its turn is not worth making
        if (artQueue.length > 40) artQueue.splice(0, artQueue.length - 40).forEach((q) => { delete arts[q.k]; });
    }

    /* ---------- the account ---------- */
    const forget = () => {
        S.home = { at: 0, loading: false, error: null, sections: [], deck: [], recent: [], label: 'My library' };
        S.lib = null; S.show = null; S.detail = null; S.search.results = null; S.search.q = '';
    };
    const signStep = () => (S.st && S.st.signin && S.st.signin.profiles ? 'profiles' : 'quick');
    function profile(id) { quiet(send({ cmd: 'profile', id })); }
    /** another profile of the same account */
    function switchProfile() { quiet(send({ cmd: 'stop' }).then(() => send({ cmd: 'profile-choose' })).then(() => { forget(); S.page = 'link'; S.stack = []; })); }
    function linkStart() { quiet(send({ cmd: 'link-start' })); }
    function linkCancel() { quiet(send({ cmd: 'link-cancel' })); }
    function signOut() {
        quiet(send({ cmd: 'stop' }).then(() => send({ cmd: 'signout' })).then(() => {
            forget();
            S.page = 'link'; S.stack = [];
            say('Signed out: this car\'s sign-in is deleted');
        }));
    }

    return Object.assign(S, {
        poll, pb, signedIn, connected, clientState, playing, active, say,
        go, top, back, loadHome, openLibrary, libMore, reloadLibrary, setSort, toggleUnwatched, openShow, selectSeason, loadDetail, loadStreams, chooseStream, open, cueAt, keepIn, forgetPlace, subtitleLook, view, nextView, away,
        markWatched, chooseAudio, chooseSubtitles,
        play, pauseResume, position, seek, skip, stop, playNext, cancelNext,
        runSearch, key, art, wide, backdrop, signStep, profile, switchProfile, linkStart, linkCancel, signOut,
    });
}

module.exports = { createStore, POSTER, SORTS, PLAYING, OVERLAY_MS, NEXT_S, SLOT_ID0, SLOTS, PAGE_SIZE };
