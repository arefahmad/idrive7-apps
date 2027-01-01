'use strict';
/**
 * ui.js - the app's pages, drawn from the store (store.js) onto the kit's recorder: signing in (Stremio's link, who watches), home, a library or a
 * catalog, a show, a film, search, the player, the passenger disclaimer. (Made from Drivefin's ui.js, MIT: see NOTICE.) No head unit in here: main.js
 * gives it the fonts, a way to make a button, and what the car says (may the picture show; is the video there),
 * so the tests and tools/shots.js can draw every page on a PC.
 *
 *   const ui = createUi({ S, B, M, btn, env });
 *     B, M     text options of the bold and the medium font ({ font, literal: true })
 *     btn(cv, key, x, y, w, h, fn, r)   a touch target (and the controller's) over what was just drawn
 *     env      { W, VID, videoReady(), pictureAllowed(), parked(), parkedWhy(), audio(): { connected, taken, error }, version }
 *   ui.draw(cv, A, fullH)          every page but the player; sets cv.scroll where the page scrolls
 *   ui.drawPlayer(cv, A, fullH)    the player (on the page, or on the full view's recorder)
 *   ui.scroll(dy) -> bool          the page's list moved by dy px (the kit's ctx.onScroll)
 *   ui.scrub                       { x, y, w, h, dur } of the progress bar last drawn, or null (main.js: a finger on it)
 *
 * The page is 1600 logical px wide; A (kit/fullscreen.js area) is the part a finger can reach.
 *
 * Node 8 only: no ?. ?? object spread, class fields or optional catch binding.
 */
const { POSTER, SORTS, NEXT_S } = require('./store');
const { DISCLAIMER } = require('./drivegate');
const KB = require('./keyboard');
const qrcodegen = require('./qrcodegen');

// black, white and greys: the pictures are the colour (the page is real black, as the frame around it, so that
// pictures can be given round corners and soft edges in their own pixels: store.js)
const C = {
    bg: '#000000', card: '#1c1c1e', pill: '#2c2c2e', line: '#2c2c2e', text: '#ffffff', grey: '#a1a1a8', dim: '#77777f',
    accent: '#ffffff', ink: '#000000', amber: '#ffb340', black: '#000000',
};
const RAIL_W = 196;

const A_ = (c, a) => { const s = String(c).replace('#', '').slice(0, 6); return '#' + s + ('0' + Math.round(Math.max(0, Math.min(1, a)) * 255).toString(16)).slice(-2); };
/** 1:02:03 or 42:05 */
const hms = (t) => { t = Math.max(0, Math.floor(t || 0)); const h = Math.floor(t / 3600), m = Math.floor(t / 60) % 60, x = t % 60; return (h ? h + ':' + ('0' + m).slice(-2) : m) + ':' + ('0' + x).slice(-2); };
/** 1 h 42 min, or 42 min */
const dur = (t) => { const m = Math.max(1, Math.round((t || 0) / 60)); return m >= 60 ? Math.floor(m / 60) + ' h ' + (m % 60 ? (m % 60) + ' min' : '') : m + ' min'; };
// the app's fonts have Latin-1 and a little punctuation: other letters lose their accents, the rest is left out
const KEEP = /[–—‘’“”•…™]/;
const MAP = { 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', 'ı': 'i', 'œ': 'oe', 'Œ': 'OE', '„': '"', '‚': '\'', '−': '-', ' ': ' ' };
function clean(s) {
    s = String(s == null ? '' : s);
    if (/^[\x20-\x7e]*$/.test(s)) return s;
    let out = '';
    for (const ch of s) {
        const c = ch.codePointAt(0);
        if ((c >= 0x20 && c <= 0x7e) || (c >= 0xa1 && c <= 0xff) || KEEP.test(ch)) out += ch;
        else if (MAP[ch] !== undefined) out += MAP[ch];
        else if (c === 9 || c === 10 || c === 13) out += ' ';
        else { const b = ch.normalize('NFD').replace(/[̀-ͯ]/g, ''); if (/^[\x20-\x7e]+$/.test(b)) out += b; }
    }
    return out;
}
/** S1 E4 of an episode */
const epTag = (it) => (it && it.parentIndex != null && it.index != null ? 'S' + it.parentIndex + ' E' + it.index : '');

function createUi(o) {
    const S = o.S, B = o.B, M = o.M, env = o.env, W = env.W || 1600;
    // a tap goes to the first target drawn under the finger: while a list to pick from is over the page, the page's own make none
    let mute = false;
    const btn = function (cv) { return mute ? cv : o.btn.apply(null, arguments); };
    const now = env.now || Date.now;
    const center = (opt) => Object.assign({ align: 'center' }, opt);
    const right = (opt) => Object.assign({ align: 'right' }, opt);
    const ui = { scrub: null, C };
    let taps = null, flash = null;

    /* ---------- text ---------- */
    const fits = {};
    function fit(cv, s, size, w, opt) {
        s = clean(s);
        const k = s + '|' + size + '|' + Math.round(w) + '|' + (opt || M).font;
        if (fits[k] !== undefined) return fits[k];
        let out = s;
        if (cv.textWidth(s, size, opt || M) > w) {
            let lo = 0, hi = s.length;
            while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (cv.textWidth(s.slice(0, mid) + '...', size, opt || M) <= w) lo = mid; else hi = mid - 1; }
            out = s.slice(0, lo).replace(/\s+$/, '') + '...';
        }
        if (Object.keys(fits).length > 1500) Object.keys(fits).slice(0, 500).forEach((x) => { delete fits[x]; });
        fits[k] = out;
        return out;
    }
    const wraps = {};
    /** s in lines no wider than w, `max` at most (the last one cut with ...) */
    function wrap(cv, s, size, w, opt, max) {
        s = clean(s);
        const k = s.length + '|' + s.slice(0, 40) + '|' + size + '|' + Math.round(w) + '|' + max;
        if (wraps[k]) return wraps[k];
        const words = s.split(/\s+/).filter(Boolean), lines = [];
        let cur = '';
        for (let i = 0; i < words.length; i++) {
            const t = cur ? cur + ' ' + words[i] : words[i];
            if (cv.textWidth(t, size, opt) <= w) { cur = t; continue; }
            if (cur) lines.push(cur);
            cur = words[i];
            if (lines.length === max) break;
        }
        if (cur && lines.length < max) lines.push(cur);
        else if (lines.length === max && (cur || lines.join(' ').length < s.length)) lines[max - 1] = fit(cv, lines[max - 1] + ' ' + cur + ' ...', size, w, opt);
        if (Object.keys(wraps).length > 200) Object.keys(wraps).slice(0, 100).forEach((x) => { delete wraps[x]; });
        wraps[k] = lines;
        return lines;
    }

    /* ---------- pieces ---------- */
    function pill(cv, key, x, y, w, h, label, fn, opt) {
        const p = opt || {}, fill = p.fill || (p.on ? C.accent : C.pill), ink = p.color || (fill === C.accent ? C.ink : C.text);
        cv.roundRect(x, y, w, h, h / 2, fill);
        cv.text(fit(cv, label, p.size || 19, w - 24, B), x + w / 2, y + h / 2 + (p.size || 19) * 0.36, p.size || 19, ink, center(B));
        if (fn) btn(cv, key, x, y, w, h, fn, h / 2);
        return x + w;
    }
    const tri = (cv, x, y, k, c) => cv.quad([[x, y - k], [x, y + k], [x + k * 1.6, y], [x + k * 1.6, y]], c);
    const tick = (cv, x, y, c) => { cv.line(x - 8, y, x - 2, y + 6, 3, c); cv.line(x - 2, y + 6, x + 9, y - 7, 3, c); };
    /** the white button that plays */
    function playBtn(cv, key, x, y, label, fn) {
        const w = Math.ceil(cv.textWidth(label, 22, B)) + 86;
        cv.roundRect(x, y, w, 58, 29, C.accent); tri(cv, x + 28, y + 29, 11, C.ink);
        cv.text(label, x + 56, y + 37, 22, C.ink, B);
        btn(cv, key, x, y, w, 58, fn, 29);
        return x + w + 14;
    }
    const pillW = (cv, label, size) => Math.ceil(cv.textWidth(clean(label), size || 19, B)) + 44;
    /** how far it was watched: a thin white line inside the picture's foot */
    function progress(cv, x, y, w, f) {
        cv.roundRect(x, y, w, 5, 2.5, A_(C.text, 0.35)); cv.roundRect(x, y, Math.max(5, w * Math.max(0.03, Math.min(1, f))), 5, 2.5, C.text);
    }
    /** a picture `size` ({ w, h as drawn }) of it (or its placeholder while it is being made), a watched mark or how far it was watched */
    function poster(cv, it, x, y, size, opt) {
        const p = opt || {}, w = size.w, h = size.h;
        const path = p.path || it.thumb || it.parentThumb || it.grandparentThumb;
        const id = S.art(path, size) || (p.other ? S.art(p.other, size) : null);
        if (id != null) cv.image(id, x, y, w, h);
        else {
            cv.roundRect(x, y, w, h, size.r, C.card);
            if (w > 100) wrap(cv, it.title || it.grandparentTitle || '', 16, w - 20, M, 3).forEach((l, i) => cv.text(l, x + w / 2, y + h / 2 - 10 + i * 20, 16, C.dim, center(M)));
        }
        if (p.plain) return;
        const left = it.leafCount != null ? it.leafCount - (it.viewedLeafCount || 0) : null;
        if (it.viewOffset > 0 && it.duration) {
            cv.gradientRect(x, y + h - 44, w, 44 - size.r, [[0, A_(C.black, 0)], [1, A_(C.black, 0.5)]]);
            progress(cv, x + 12, y + h - 16, w - 24, it.viewOffset / it.duration);
        } else if (left === null ? it.viewCount > 0 : left === 0 && it.leafCount > 0) {
            cv.circle(x + w - 20, y + 20, 14, A_(C.black, 0.62)); tick(cv, x + w - 20.5, y + 20, C.text);
        }
    }
    function back(cv, x, y, fn) {
        cv.circle(x + 26, y + 26, 26, A_('#3a3a3c', 0.8));
        cv.line(x + 31, y + 15, x + 20, y + 26, 3.5, C.text); cv.line(x + 20, y + 26, x + 31, y + 37, 3.5, C.text);
        btn(cv, 'back', x, y, 52, 52, fn || (() => S.back()), 26);
    }
    function message(cv, x, y, w, head, sub, lines) {
        cv.text(fit(cv, head, 30, w, B), x + w / 2, y, 30, C.text, center(B));
        if (sub) wrap(cv, sub, 19, Math.min(w, 900), M, 3).forEach((l, i) => cv.text(l, x + w / 2, y + 40 + i * 27, 19, C.grey, center(M)));
        (lines || []).forEach((l, i) => cv.text(fit(cv, String(l), 14, w - 40, M), x + w / 2, y + 140 + i * 20, 14, C.dim, center(M)));
    }
    // (in twelve steps a second, not one for every frame the renderer can take: a frame that is the same as the last
    // is not sent, and the head unit has a film to decode)
    const spinner = (cv, cx, cy) => { const a = (Math.floor(now() / 80) * 24) % 360; cv.arc(cx, cy, 15, 20, a, a + 270, C.accent, { round: true }); };

    /* ---------- the rail ---------- */
    function rail(cv, A) {
        const x = A.x, w = RAIL_W;
        const secs = S.home.sections.slice(0, 4), more = S.home.sections.slice(4);
        const items = [{ k: 'home', label: 'Home', on: S.page === 'home', run: () => { S.top('home'); S.loadHome(false); } }]
            .concat(secs.map((s) => ({ k: 'lib' + s.key, label: s.title, on: (S.page === 'library' && S.lib && S.lib.key === s.key), run: () => S.openLibrary(s) })))
            .concat(more.length ? [{ k: 'more', label: 'More', on: S.page === 'library' && S.lib && more.some((m) => m.key === S.lib.key), run: () => {
                S.picker = { title: 'Catalogs of your add-ons', scroll: 0, rows: more.map((m) => ({ label: m.title, sub: m.from, on: !!(S.lib && S.lib.key === m.key), run: () => { S.picker = null; S.openLibrary(m); } })) };
            } }] : [])
            .concat([{ k: 'search', label: 'Search', on: S.page === 'search', run: () => S.top('search') }]);
        const step = 54;
        items.forEach((it, i) => {
            const y = A.y + i * step;
            if (it.on) cv.roundRect(x, y, w, step - 8, 23, C.pill);
            cv.text(fit(cv, it.label, 20, w - 36, it.on ? B : M), x + 20, y + 30, 20, it.on ? C.text : C.grey, it.on ? B : M);
            btn(cv, 'rail_' + it.k, x, y - 2, w, step - 4, it.run, 23);
        });
        // what plays, and whose library this is
        let by = A.y + A.h;
        const ac = S.st && S.st.account;
        if (ac && ac.user) {
            by -= 36;
            const id = ac.face ? S.art(ac.face, POSTER.mini) : null;
            if (id != null) cv.image(id, x + 18, by + 3, 30, 30); else { cv.circle(x + 33, by + 18, 15, C.pill); cv.text(clean(ac.user).slice(0, 1).toUpperCase(), x + 33, by + 23.5, 15, C.text, center(B)); }
            cv.text(fit(cv, ac.user, 17, w - 70, M), x + 56, by + 24, 17, C.grey, M);
            if (ac.several) btn(cv, 'rail_who', x + 6, by, w - 12, 36, () => S.switchProfile(), 12);
        }
        if (S.active()) {
            by -= 58;
            const p = S.pb();
            cv.roundRect(x, by, w, 50, 16, C.card);
            if (p.state === 'paused') tri(cv, x + 18, by + 25, 9, C.text);
            else { cv.roundRect(x + 18, by + 16, 5, 18, 1.5, C.text); cv.roundRect(x + 27, by + 16, 5, 18, 1.5, C.text); }
            cv.text(fit(cv, p.item.title || p.item.grandparentTitle, 15, w - 60, B), x + 44, by + 22, 15, C.text, B);
            cv.text(hms(S.position()), x + 44, by + 40, 13, C.grey, M);
            btn(cv, 'rail_now', x, by, w, 50, () => { S.go('player'); S.overlayUntil = now() + 6000; }, 16);
        }
    }

    /* ---------- home ---------- */
    function connecting(cv, x0, A) {
        const w = A.right - x0, cl = S.st && S.st.client, y = A.y + 190;
        if (S.svcErr) return message(cv, x0, y, w, S.svcErrCode === 'ENOSVC' ? 'The Stremio service is not installed' : 'Cannot reach the Stremio service',
            S.svcErrCode === 'ENOSVC' ? 'In the MGU Store, install "Stremio service" from the same source, then restart the head unit once.' : S.svcErr);
        if (S.st && S.st.uplink && !S.st.uplink.online && (!cl || cl.state !== 'connected'))
            return message(cv, x0, y, w, 'No internet', 'The head unit is offline. Connect it in the MGU Store (Settings: Wi-Fi, a phone on USB, or an LTE stick), then come back.', cl && cl.error ? [cl.error] : null);
        if (cl && cl.state === 'error') return message(cv, x0, y, w, 'Cannot reach Stremio', cl.error || '', (S.st.log || []).slice(-3));
        spinner(cv, x0 + w / 2, y - 60);
        message(cv, x0, y, w, 'Connecting to Stremio...', '');
        return null;
    }
    const colsOf = (size, w, gap) => Math.max(1, Math.floor((w + gap) / (size.w + gap)));
    /** posters side by side over the whole width; lines: how many rows of them */
    function row(cv, key, label, list, x0, y, w, lines) {
        cv.text(label, x0, y + 20, 22, C.text, B);
        const sz = POSTER.grid, n = colsOf(sz, w, 12), gap = n > 1 ? (w - n * sz.w) / (n - 1) : 0;
        list.slice(0, n * lines).forEach((it, i) => {
            const x = x0 + (i % n) * (sz.w + gap), py = y + 34 + Math.floor(i / n) * (sz.h + 16);
            poster(cv, it, x, py, sz);
            btn(cv, key + it.key, x, py, sz.w, sz.h, () => S.open(it), sz.r);
        });
    }
    /** "continue watching": a wide picture of each, its name and how much is left; a tap goes straight on where it was */
    function deck(cv, list, x0, y, w) {
        cv.text('Continue watching', x0, y + 20, 22, C.text, B);
        const sz = POSTER.wide, n = colsOf(sz, w, 14), gap = n > 1 ? (w - n * sz.w) / (n - 1) : 0;
        list.slice(0, n).forEach((it, i) => {
            const x = x0 + i * (sz.w + gap), py = y + 34, ep = it.type === 'episode', rest = it.duration ? it.duration - (it.viewOffset || 0) : 0;
            poster(cv, it, x, py, sz, { path: S.wide(it), other: it.grandparentThumb || it.thumb });
            const sub = [ep ? epTag(it) : it.year ? String(it.year) : '', rest > 60 ? dur(rest) + ' left' : ''].filter(Boolean).join('   '), sw = cv.textWidth(sub, 15, M);
            cv.text(fit(cv, ep ? it.grandparentTitle : it.title, 17, sz.w - sw - 18, B), x + 2, py + sz.h + 24, 17, C.text, B);
            cv.text(sub, x + sz.w - 2, py + sz.h + 24, 15, C.grey, right(M));
            btn(cv, 'deck_' + it.key, x, py, sz.w, sz.h + 30, () => S.play(it, it.viewOffset || 0), sz.r);
        });
    }
    function drawHome(cv, A, x0) {
        const w = A.right - x0, h = S.home;
        if (!S.connected()) return connecting(cv, x0, A);
        S.loadHome(false);
        if (!h.at && h.loading) { spinner(cv, x0 + w / 2, A.y + 150); return message(cv, x0, A.y + 220, w, 'Loading your library...', ''); }
        if (h.error && !h.sections.length) return message(cv, x0, A.y + 190, w, 'The library did not load', h.error, (S.st.log || []).slice(-3));
        let y = A.y;
        if (h.deck.length) { deck(cv, h.deck, x0, y, w); y += POSTER.wide.h + 78; }
        if (h.recent.length) { cv.clip(x0 - 4, y, w + 8, W); row(cv, 'rec_', h.label, h.recent, x0, y, w, h.deck.length ? 1 : 2); cv.noclip(); }
        else if (!h.deck.length) message(cv, x0, A.y + 190, w, 'Nothing here yet', 'Choose a library on the left.');
        return null;
    }

    /* ---------- a library: a grid of posters ---------- */
    let scrollMax = 0, scrollOf = null;   // the list the page shows: { scroll } and how far it goes
    function drawLibrary(cv, A, x0) {
        const l = S.lib, w = A.right - x0;
        if (!l) return;
        if (!S.connected()) return connecting(cv, x0, A);
        // the bar: its name, how many, the order, unwatched only
        cv.text(fit(cv, l.title, 30, 420, B), x0, A.y + 34, 30, C.text, B);
        const tw = cv.textWidth(fit(cv, l.title, 30, 420, B), 30, B);
        if (l.total !== null && l.lib) cv.text(String(l.total), x0 + tw + 16, A.y + 34, 20, C.dim, M);
        const sortLabel = (SORTS.filter((s) => s[0] === l.sort)[0] || SORTS[0])[1];
        const uw = pillW(cv, 'Unwatched'), sw = pillW(cv, 'Sort: ' + sortLabel);
        if (l.lib) pill(cv, 'lib_unw', A.right - uw, A.y + 4, uw, 42, 'Unwatched', () => S.toggleUnwatched(), { on: l.unwatched });
        if (l.lib) pill(cv, 'lib_sort', A.right - uw - 12 - sw, A.y + 4, sw, 42, 'Sort: ' + sortLabel, () => {
            S.picker = { title: 'Sort by', rows: SORTS.map((s) => ({ label: s[1], on: l.sort === s[0], run: () => { S.picker = null; S.setSort(s[0]); } })) };
        });
        const gy = A.y + 60, gh = A.bottom - gy;
        if (!l.items.length) {
            if (l.loading) { spinner(cv, x0 + w / 2, gy + 110); return; }
            return message(cv, x0, gy + 150, w, l.error ? 'This library did not load' : 'Nothing here', l.error || (l.unwatched ? 'Everything in it is watched.' : ''));
        }
        const sz = POSTER.grid, cols = colsOf(sz, w, 12), gap = cols > 1 ? (w - cols * sz.w) / (cols - 1) : 0, rowH = sz.h + 16;
        const rows = Math.ceil(l.items.length / cols);
        scrollMax = Math.max(0, rows * rowH - gh + 8); scrollOf = l;
        l.scroll = Math.max(0, Math.min(scrollMax, l.scroll));
        if (scrollMax > 0) cv.scroll = true;
        cv.clip(x0 - 4, gy, w + 8, gh);
        const r0 = Math.floor(l.scroll / rowH), r1 = Math.min(rows - 1, Math.floor((l.scroll + gh) / rowH));
        for (let r = r0; r <= r1; r++) {
            for (let c = 0; c < cols; c++) {
                const it = l.items[r * cols + c];
                if (!it) break;
                const x = x0 + c * (sz.w + gap), y = gy + r * rowH - l.scroll;
                poster(cv, it, x, y, sz);
                // (only what is whole on screen takes a tap: a row cut by the bar above would reach over it)
                const ya = Math.max(y, gy), yb = Math.min(y + sz.h, A.bottom);
                if (yb - ya > 60) btn(cv, 'li_' + it.key, x, ya, sz.w, yb - ya, () => S.open(it), sz.r);
            }
        }
        cv.noclip();
        // near its end: the next ones are asked for
        if (l.total !== null && l.items.length < l.total && l.scroll > scrollMax - rowH * 2) S.libMore();
        if (scrollMax > 0) {
            const th = Math.max(40, gh * gh / (rows * rowH));
            cv.roundRect(A.right + 2, gy + (gh - th) * (l.scroll / scrollMax), 4, th, 2, '#48484a');
        }
    }

    /* ---------- a show ---------- */
    function drawShow(cv, A, x0) {
        const sh = S.show, w = A.right - x0;
        if (!sh) return;
        back(cv, x0, A.y);
        cv.text(fit(cv, sh.title, 30, w - 420, B), x0 + 70, A.y + 37, 30, C.text, B);
        if (sh.loading) { spinner(cv, x0 + w / 2, A.y + 200); return; }
        if (sh.error || !sh.seasons.length) return message(cv, x0, A.y + 220, w, sh.error ? 'This show did not load' : 'No seasons', sh.error || '');
        const se = sh.seasons[sh.sel], eps = sh.episodes[se.key] || { loading: true };
        // the season: a pill; a tap lists them all
        const many = sh.seasons.length > 1, label = se.title, sw = pillW(cv, label) + (many ? 24 : 0);
        cv.roundRect(A.right - sw, A.y + 5, sw, 44, 22, C.pill); cv.text(label, A.right - sw + 22, A.y + 34, 19, C.text, B);
        if (many) { cv.line(A.right - 34, A.y + 24, A.right - 27, A.y + 31, 2.5, C.grey); cv.line(A.right - 27, A.y + 31, A.right - 20, A.y + 24, 2.5, C.grey); }
        if (many) btn(cv, 'sh_season', A.right - sw, A.y + 5, sw, 44, () => {
            S.picker = { title: sh.title, rows: sh.seasons.map((x, i) => ({ label: x.title, note: (x.leafCount || 0) + ' episodes', on: i === sh.sel, run: () => { S.picker = null; S.selectSeason(i); } })) };
        }, 22);
        // the episodes, each with its picture
        const ly = A.y + 66, lx = x0, lw = w, gh = A.bottom + 20 - ly, sz = POSTER.still, rowH = sz.h + 18;
        if (!eps.items) {
            if (eps.loading) spinner(cv, lx + lw / 2, ly + 120); else message(cv, lx, ly + 140, lw, 'The episodes did not load', eps.error || '');
            return;
        }
        if (!eps.items.length) return message(cv, lx, ly + 140, lw, 'No episodes here yet', '');
        scrollMax = Math.max(0, eps.items.length * rowH - gh); scrollOf = sh;
        sh.scroll = Math.max(0, Math.min(scrollMax, sh.scroll));
        if (scrollMax > 0) cv.scroll = true;
        cv.clip(lx - 4, ly, lw + 8, gh);
        eps.items.forEach((e, i) => {
            const y = ly + i * rowH - sh.scroll;
            if (y + rowH < ly || y > A.bottom) return;
            const tx = lx + sz.w + 24, tw = lw - sz.w - 24 - 150;
            poster(cv, { title: '', viewOffset: e.viewOffset, duration: e.duration, viewCount: e.viewCount }, lx, y, sz, { path: e.thumb, other: sh.art });
            cv.text(fit(cv, (e.index != null ? e.index : i + 1) + '.  ' + (e.title || 'Episode'), 21, tw, B), tx, y + 28, 21, C.text, B);
            wrap(cv, e.summary || '', 16, tw, M, 2).forEach((l, k) => cv.text(l, tx, y + 54 + k * 22, 16, C.grey, M));
            const rest = e.viewOffset > 0 && e.duration ? dur(e.duration - e.viewOffset) + ' left' : e.duration ? dur(e.duration) : '';
            cv.text(rest, lx + lw - 2, y + 28, 17, C.grey, right(M));
            const ya = Math.max(y, ly), yb = Math.min(y + rowH - 8, A.bottom);
            if (yb - ya > 40) btn(cv, 'ep_' + e.key, lx, ya, lw, yb - ya, () => S.open(e), 14);
        });
        cv.noclip();
    }

    /* ---------- one film or episode ---------- */
    function drawDetail(cv, A, x0) {
        const d = S.detail, w = A.right - x0;
        if (!d) return;
        if (d.item) {
            // its picture behind the page, on the right; its soft edges are in its own pixels (store.js)
            const id = S.backdrop(d.item.art, 960, 540), bw = 1160, bh = bw * 9 / 16;
            if (id != null) cv.image(id, W + 60 - bw, -50, bw, bh);
            else if (!d.item.art) poster(cv, d.item, A.right - POSTER.detail.w - 30, A.y + 50, POSTER.detail, { plain: true });
        }
        back(cv, x0, A.y);
        if (!d.item) {
            if (d.loading) spinner(cv, x0 + w / 2, A.y + 200); else message(cv, x0, A.y + 220, w, 'This did not load', d.error || '');
            return;
        }
        const it = d.item, ep = it.type === 'episode', tx = x0, tw = 700;
        cv.text(fit(cv, ep ? clean(it.grandparentTitle) + '   ' + epTag(it) : (it.genres || []).join(', '), 19, 800, M), x0 + 70, A.y + 33, 19, C.grey, M);
        const name = wrap(cv, it.title || '', 46, tw, B, 2), about = wrap(cv, it.summary || '', 19, tw - 40, M, name.length > 1 ? 3 : 4);
        // (from the foot up: the buttons always stand in the same place)
        const by = A.bottom - 132;
        let y = by - 30 - about.length * 27 - 34 - (name.length - 1) * 52;
        name.forEach((l, i) => cv.text(l, tx, y + i * 52, 46, C.text, B));
        y += (name.length - 1) * 52 + 36;
        const meta = [it.year, it.duration ? dur(it.duration) : null, it.contentRating, it.rating ? it.rating.toFixed(1) + ' / 10' : null].filter(Boolean).join('    ');
        cv.text(fit(cv, meta, 19, tw, B), tx, y, 19, C.text, B);
        y += 6;
        about.forEach((ln) => { y += 27; cv.text(ln, tx, y, 19, '#c7c7cc', M); });
        // play: where it was, or from the start
        y = by;
        let bx = tx;
        const g_ = A_('#48484a', 0.85), resume = it.viewOffset > 30 && (!it.duration || it.viewOffset < it.duration - 60);
        if (resume) {
            bx = playBtn(cv, 'd_resume', bx, y, 'Resume  ' + hms(it.viewOffset), () => S.play(it, it.viewOffset));
            bx = pill(cv, 'd_start', bx, y, pillW(cv, 'From the start', 20), 58, 'From the start', () => S.play(it, 0), { size: 20, fill: g_ }) + 14;
        } else bx = playBtn(cv, 'd_play', bx, y, 'Play', () => S.play(it, 0));
        const seen = it.viewCount > 0 && !resume;
        bx = pill(cv, 'd_seen', bx, y, pillW(cv, seen ? 'Mark unwatched' : 'Mark watched', 20), 58, seen ? 'Mark unwatched' : 'Mark watched', () => S.markWatched(it, !seen), { size: 20, fill: g_ }) + 14;
        const rows_ = [{ label: it.inLib ? 'Take out of my library' : 'Add to my library', run: () => { S.picker = null; S.keepIn(it); } }].concat(it.viewOffset > 0 ? [{ label: 'Take out of Continue watching', run: () => { S.picker = null; S.forgetPlace(it); } }] : [])
            .concat(ep && it.grandparentKey ? [{ label: 'All episodes', run: () => { S.picker = null; S.openShow(it.grandparentKey, it.grandparentTitle, it.parentKey); } }] : []);
        pill(cv, 'd_more', bx, y, 92, 58, 'More', () => { S.picker = { title: it.title, scroll: 0, rows: rows_ }; }, { size: 20, fill: g_ });
        // the stream it plays from: the best of what the add-ons offer, or another one
        y += 78;
        if (!d.streams) { spinner(cv, tx + 20, y + 22); cv.text('Looking for streams...', tx + 50, y + 29, 18, C.grey, M); }
        else if (!d.streams.length) {
            const px = pill(cv, 'd_again', tx, y, 150, 44, 'Look again', () => S.loadStreams(d), { size: 17, fill: g_ }) + 16;
            cv.text(fit(cv, d.streamsError || 'No streams for this.', 17, A.right - px, M), px, y + 28, 17, C.amber, M);
        } else {
            const s0 = d.streams.filter((q) => q.id === d.sel)[0] || d.streams[0], lb = (d.sel && d.sel !== d.streams[0].id ? '' : 'Best:  ') + s0.name;
            const px = pill(cv, 'd_stream', tx, y, Math.min(620, pillW(cv, lb, 17)), 44, lb, () => S.chooseStream(), { size: 17, fill: g_ }) + 16;
            cv.text(s0.cached ? d.streams.length + ' to choose from' : 'Not ready on your debrid service yet: it may take a while', px, y + 28, 16, s0.cached ? C.grey : C.amber, M);
        }
    }

    /* ---------- the on-screen keyboard, and a field it types into (search, signing in) ---------- */
    /** kb's keys in a block fw wide from (x0, ky), no lower than `bottom`; a tap runs press(id); enter: its own key's word */
    function keys(cv, kb, x0, ky, fw, bottom, press, enter) {
        const rows = kb.rows(), kh = Math.min(72, (bottom - ky) / rows.length - 8), unit = (fw - 9 * 8) / 10;
        rows.forEach((r, ri) => {
            const wide = (id) => (id === '#space' ? 4 : id.length > 1 ? 1.5 : 1);
            const total = r.reduce((a, id) => a + wide(id), 0), gapN = r.length - 1;
            let x = x0 + (fw - (total * unit + gapN * 8)) / 2;
            r.forEach((id) => {
                const kw = wide(id) * unit, y = ky + ri * (kh + 8);
                const label = id === '#shift' ? 'Shift' : id === '#back' ? 'Del' : id === '#layer' ? (kb.layer === '123' ? 'abc' : '123') : id === '#space' ? 'space' : id === '#enter' ? enter : id;
                const lit = id === '#enter' || (id === '#shift' && kb.layer === 'ABC');
                cv.roundRect(x, y, kw, kh, 12, lit ? C.accent : id[0] === '#' ? C.card : C.pill);
                cv.text(label, x + kw / 2, y + kh / 2 + 9, id.length > 1 ? 18 : 26, lit ? C.ink : C.text, center(id.length > 1 ? B : M));
                btn(cv, 'k_' + ri + '_' + id, x, y, kw, kh, () => press(id), 14);
                x += kw + 8;
            });
        });
    }
    /** the end of s that fits into w (what is typed last is what shows) */
    function tail(cv, s, size, w) {
        s = clean(s);
        if (cv.textWidth(s, size, M) <= w) return s;
        let lo = 0, hi = s.length;
        while (lo < hi) { const mid = (lo + hi) >> 1; if (cv.textWidth('...' + s.slice(mid), size, M) <= w) hi = mid; else lo = mid + 1; }
        return '...' + s.slice(lo);
    }
    /** a text field: what was typed (a password as stars) or what to type; the caret while it is typed into; a tap runs tap */
    function field(cv, key, x, y, w, f, hint, on, tap) {
        // (one of several: the one typed into has a ring)
        if (on && tap) cv.roundRect(x - 3, y - 3, w + 6, 60, 30, C.accent);
        cv.roundRect(x, y, w, 54, 27, C.card);
        const shown = tail(cv, KB.display(f), 24, w - 60);
        cv.text(shown || hint, x + 26, y + 36, 24, shown ? C.text : C.dim, M);
        if (on && Math.floor(now() / 500) % 2 === 0) cv.fillRect(x + 28 + (shown ? cv.textWidth(shown, 24, M) : 0), y + 12, 2, 30, C.accent);
        if (tap) btn(cv, key, x, y, w, 54, tap, 27);
    }

    /* ---------- search ---------- */
    function drawSearch(cv, A, x0) {
        const s = S.search, w = A.right - x0;
        if (!S.connected()) return connecting(cv, x0, A);
        const fw = 660;
        field(cv, 's_field', x0, A.y + 2, fw, s.field, 'Search films and shows', true, null);
        keys(cv, s.kb, x0, A.y + 74, fw, A.bottom, (id) => S.key(id), 'Find');
        // what was found
        const lx = x0 + fw + 30, lw = A.right - lx, ly = A.y + 2, gh = A.bottom - ly, sz = POSTER.small, rowH = sz.h + 14;
        if (s.loading) { spinner(cv, lx + lw / 2, ly + 140); return null; }
        if (!s.results) { cv.text('Type a title, then Find.', lx + lw / 2, ly + 150, 20, C.dim, center(M)); return null; }
        if (!s.results.length) { message(cv, lx, ly + 150, lw, 'Nothing found', s.error || '"' + clean(s.q) + '"'); return null; }
        scrollMax = Math.max(0, s.results.length * rowH - gh); scrollOf = s;
        s.scroll = Math.max(0, Math.min(scrollMax, s.scroll));
        if (scrollMax > 0) cv.scroll = true;
        cv.clip(lx - 4, ly, lw + 8, gh);
        s.results.forEach((it, i) => {
            const y = ly + i * rowH - s.scroll;
            if (y + rowH < ly || y > A.bottom) return;
            poster(cv, it, lx, y, sz, { plain: true });
            const tx = lx + sz.w + 20, tw = lw - sz.w - 30;
            cv.text(fit(cv, it.title, 21, tw, B), tx, y + sz.h / 2 - 2, 21, C.text, B);
            const sub = it.type === 'episode' ? clean(it.grandparentTitle || '') + '   ' + epTag(it) : (it.type === 'show' ? 'Show' : 'Film') + (it.year ? '   ' + it.year : '');
            cv.text(fit(cv, sub, 16, tw, M), tx, y + sz.h / 2 + 22, 16, C.grey, M);
            const ya = Math.max(y, ly), yb = Math.min(y + rowH - 6, A.bottom);
            if (yb - ya > 40) btn(cv, 'sr_' + it.key, lx, ya, lw, yb - ya, () => S.open(it), 12);
        });
        cv.noclip();
        return null;
    }

    /* ---------- signing in: Stremio's link, then who watches ---------- */
    let qrMemo = null;
    function qr(text) {
        if (!qrMemo || qrMemo.text !== text) qrMemo = { text, code: qrcodegen.QrCode.encodeText(text, qrcodegen.QrCode.Ecc.MEDIUM) };
        return qrMemo.code;
    }
    const OFFLINE = 'The head unit is offline: connect it in the MGU Store (Settings) first.';
    function drawLink(cv, A) {
        const x0 = A.x + 20, w = A.w - 40, cl = S.st && S.st.client, si = S.st && S.st.signin;
        if (S.svcErr || !S.st || !si) {
            return message(cv, x0, A.y + 200, w, S.svcErrCode === 'ENOSVC' ? 'The Stremio service is not installed' : S.svcErr ? 'Cannot reach the Stremio service' : 'Starting...',
                S.svcErrCode === 'ENOSVC' ? 'In the MGU Store, install "Stremio service" from the same source, then restart the head unit once.' : S.svcErr || '');
        }
        if (S.signStep() === 'profiles') drawProfiles(cv, A, si); else drawQuick(cv, A, x0, si, cl, !S.st.uplink || S.st.uplink.online);
        return null;
    }
    function drawQuick(cv, A, x0, si, cl, online) {
        const refused = !!(cl && cl.state === 'refused'), qs = 320, qx = A.right - qs - 50, qy = A.y + 40, tw = qx - x0 - 60;
        cv.text(refused ? 'Sign in to Stremio again' : 'Sign in to Stremio', x0, A.y + 70, 42, C.text, B);
        ['1.   Scan the code with your phone, or open  link.stremio.com', '2.   Sign in there if it asks, and allow this device.', '3.   This screen goes on by itself.']
            .forEach((l, i) => cv.text(fit(cv, l, 22, tw, M), x0, A.y + 124 + i * 38, 22, '#e6e6ec', M));
        const cy = A.y + 262, code = si.code ? String(si.code) : '';
        if (code) {
            code.split('').slice(0, 8).forEach((ch, i) => {
                cv.roundRect(x0 + i * 88, cy, 78, 100, 18, C.card);
                cv.text(ch, x0 + i * 88 + 39, cy + 70, 54, C.text, center(B));
            });
            const bx = x0 + Math.min(8, code.length) * 88 + 24;
            spinner(cv, bx + 16, cy + 32);
            cv.text('Waiting for your phone...', bx + 46, cy + 39, 20, C.text, M);
            pill(cv, 'ln_cancel', bx, cy + 60, 130, 40, 'Cancel', () => S.linkCancel(), { size: 17 });
            const q = qr(si.link || 'https://link.stremio.com/' + code), qn = q.size + 6, mm = (qs - 16) / qn;
            cv.roundRect(qx, qy, qs, qs, 24, '#ffffff');
            for (let y = 0; y < q.size; y++) for (let x = 0; x < q.size; x++) if (q.getModule(x, y)) cv.fillRect(qx + 8 + (x + 3) * mm, qy + 8 + (y + 3) * mm, mm + 0.6, mm + 0.6, '#000000');
        } else {
            const asking = si.asking && !si.error;
            pill(cv, 'ln_get', x0, cy, 250, 70, asking ? 'One moment...' : 'Get a code', asking ? null : () => S.linkStart(), { fill: asking ? C.pill : C.accent, size: 25 });
        }
        const note = si.error ? si.error : code ? '' : !online ? OFFLINE : refused ? (cl.error || '') : '';
        if (note) cv.text(fit(cv, note, 18, tw, M), x0, cy + 138, 18, C.amber, M);
        cv.text(fit(cv, 'No password is typed in the car. Your add-ons, library and places come along.  Stremio ' + (env.version || '') + ', an unofficial app.', 15, A.w - 60, M), x0, A.bottom - 10, 15, C.dim, M);
    }
    function drawProfiles(cv, A, si) {
        const l = si.profiles, cw = 190, gap = 26, n = Math.min(7, l.length), x0 = (W - n * cw - (n - 1) * gap) / 2, y = A.y + 130, tint = ['#5e5ce6', '#ff375f', '#30b0c7', '#ff9f0a', '#0a84ff', '#8e8e93', '#bf5af2'];
        cv.text('Who\'s watching?', W / 2, A.y + 80, 42, C.text, center(B));
        l.slice(0, n).forEach((p, i) => {
            const x = x0 + i * (cw + gap);
            const id = p.face ? S.art(p.face, POSTER.face) : null;
            if (id != null) cv.image(id, x, y, cw, cw); else cv.circle(x + cw / 2, y + cw / 2, cw / 2, tint[i % tint.length]);
            if (id == null) cv.text(clean(p.name).slice(0, 1).toUpperCase() || '?', x + cw / 2, y + cw / 2 + 32, 88, C.text, center(B));
            cv.text(fit(cv, p.name, 23, cw, B), x + cw / 2, y + cw + 38, 23, C.text, center(B));
            if (p.locked) cv.text('has a PIN', x + cw / 2, y + cw + 62, 15, C.dim, center(M));
            if (!si.busy) btn(cv, 'who_' + p.id, x, y, cw, cw + 50, () => S.profile(p.id), 40);
        });
        if (si.busy) spinner(cv, W / 2, A.bottom - 40);
        else if (si.error) cv.text(fit(cv, si.error, 18, 900, M), W / 2, A.bottom - 30, 18, C.amber, center(M));
    }

    /* ---------- the passenger disclaimer (Settings: Video while driving) ---------- */
    function drawConsent(cv, A, h) {
        const x0 = A.x + 60, w = A.w - 120;
        cv.text('Video while driving', x0, A.y + 56, 38, C.text, B);
        DISCLAIMER.forEach((l, i) => cv.text(l, x0, A.y + 112 + i * 32 + (i > 0 ? 10 : 0) + (i > 3 ? 12 : 0), i === 0 ? 23 : 20, i === 0 ? C.amber : '#e2e2ea', i === 0 ? B : M));
        const parked = env.parked(), y = A.bottom - 96;
        if (!parked) cv.text('Park the car to change this (selector in P, standing still). Now: ' + env.parkedWhy() + '.', x0, y - 18, 17, C.amber, M);
        const lb = 'I understand: switch it on', bw = pillW(cv, lb, 22) + 20;
        pill(cv, 'c_yes', x0, y, bw, 62, lb, parked ? () => h.accept() : null, { fill: parked ? C.accent : C.pill, color: parked ? C.ink : C.dim, size: 22 });
        pill(cv, 'c_no', x0 + bw + 18, y, 220, 62, 'Leave it off', () => h.decline(), { size: 22 });
        cv.text('Without this, the picture shows only while the car is parked. The sound always plays.', x0 + bw + 262, y + 38, 16, C.grey, M);
        return w;
    }

    /* ---------- a list to pick from, over the page ---------- */
    function drawPicker(cv, A, fullH) {
        const p = S.picker;
        cv.fillRect(0, 0, W, fullH, A_(C.black, 0.6));
        const rowH = p.rows.some((r) => r.sub) ? 68 : 58, most = Math.floor((A.h - 110) / rowH), n = Math.min(p.rows.length, most), pw = p.wide ? 1060 : 620, ph = 84 + n * rowH + 16;
        const px = (W - pw) / 2, py = A.y + Math.max(0, (A.h - ph) / 2), top = py + 76, gh = n * rowH;
        scrollMax = Math.max(0, p.rows.length * rowH - gh); scrollOf = p;
        p.scroll = Math.max(0, Math.min(scrollMax, p.scroll || 0));
        if (scrollMax > 0) cv.scroll = true;
        cv.roundRect(px, py, pw, ph, 28, C.card);
        cv.text(fit(cv, p.title, 24, pw - 60, B), px + 30, py + 48, 24, C.text, B);
        cv.clip(px, top, pw, gh);
        p.rows.forEach((r, i) => {
            const y = top + i * rowH - p.scroll;
            if (y + rowH <= top || y >= top + gh) return;
            if (i) cv.fillRect(px + 30, y, pw - 60, 1, '#38383a');
            const nw = r.note ? cv.textWidth(r.note, 17, M) + 20 : 0;
            cv.text(fit(cv, r.label, 20, pw - 120 - nw, r.on ? B : M), px + 30, y + (r.sub ? 30 : 36), 20, C.text, r.on ? B : M);
            if (r.sub) cv.text(fit(cv, r.sub, 15, pw - 120, M), px + 30, y + 52, 15, C.grey, M);
            if (r.note) cv.text(r.note, px + pw - 70, y + 36, 17, C.grey, right(M));
            if (r.on) tick(cv, px + pw - 42, y + rowH / 2, C.text);
            const a = Math.max(y, top), b = Math.min(y + rowH - 2, top + gh);
            if (b - a > 20) btn(cv, 'pk_' + i, px + 12, a, pw - 24, b - a, r.run, 14);
        });
        cv.noclip();
        if (scrollMax > 0) { const th = Math.max(36, gh * gh / (p.rows.length * rowH)); cv.roundRect(px + pw - 9, top + (gh - th) * (p.scroll / scrollMax), 4, th, 2, C.dim); }
        btn(cv, 'pk_out', 0, 0, W, fullH, () => { S.picker = null; }, 0);     // a tap beside it closes it (drawn last: the rows are asked first)
    }

    /** the car's volume while it is turned, as in Car Lyrics: a speaker, the level as a bar, its number (S.vol: { n, at, until }; the car's own bar does not show over this screen) */
    ui.volume = function (cv, A) {
        const v = S.vol, t = now();
        if (!v || t > v.until + 250) return;
        const k = Math.max(0, Math.min(1, (t - v.at) / 160, (v.until + 250 - t) / 250)), w = 400, h = 60, x = Math.round(A.x + (A.right - A.x - w) / 2), y = A.y + 14, c = (al) => A_('#ffffff', al * k);
        cv.roundRect(x, y, w, h, h / 2, A_('#2c2c2e', 0.94 * k));
        cv.roundRect(x + 27, y + 24, 8, 12, 2, c(1)); cv.quad([[x + 33, y + 24], [x + 43, y + 16], [x + 43, y + 44], [x + 33, y + 36]], c(1));
        if (v.n === 0) { cv.line(x + 50, y + 23, x + 62, y + 37, 3, c(1)); cv.line(x + 62, y + 23, x + 50, y + 37, 3, c(1)); }
        const bx = x + 74, bw = w - 74 - 70, f = Math.max(0, Math.min(1, v.n / v.max));
        cv.roundRect(bx, y + h / 2 - 4, bw, 8, 4, c(0.25));
        if (f > 0) cv.roundRect(bx, y + h / 2 - 4, Math.max(8, bw * f), 8, 4, c(1));
        cv.text(String(v.n), x + w - 26, y + 39, 24, c(1), right(B));
    };
    function toast(cv, A) {
        const t = S.toast;
        if (!t || now() >= t.until) return;
        const s = fit(cv, t.text, 19, 900, B), tw = cv.textWidth(s, 19, B) + 56;
        cv.roundRect((W - tw) / 2, A.bottom - 60, tw, 46, 23, A_('#3a3a3c', 0.97));
        cv.text(s, W / 2, A.bottom - 30, 19, C.text, center(B));
    }

    /* ---------- every page but the player ---------- */
    ui.draw = function (cv, A, fullH, consent) {
        scrollOf = null; scrollMax = 0; ui.scrub = null;
        cv.fillRect(0, 0, W, fullH, C.bg);
        mute = !!S.picker;
        if (S.page === 'consent') drawConsent(cv, A, consent);
        else if (S.page === 'link' || !S.signedIn()) drawLink(cv, A);
        else {
            rail(cv, A);
            const x0 = A.x + RAIL_W + 24;
            if (S.page === 'library') drawLibrary(cv, A, x0);
            else if (S.page === 'show') drawShow(cv, A, x0);
            else if (S.page === 'detail') drawDetail(cv, A, x0);
            else if (S.page === 'search') drawSearch(cv, A, x0);
            else drawHome(cv, A, x0);
        }
        mute = false;
        if (S.picker) drawPicker(cv, A, fullH);
        toast(cv, A); ui.volume(cv, A);
    };
    /** the page's list moved by dy px (a finger, or the controller turned on it); false at its end */
    /** the pointer of the touch surface at x, y: what it is on lit up, then the pointer itself (a white dot in a soft dark ring) */
    ui.pointer = function (cv, P, targets) {
        if (!P.shown) return;
        const T = ui.under(targets, P.x, P.y);
        if (T && !/^(p_pic|pk_out)/.test(T.key)) { cv.roundRect(T.x - 2, T.y - 2, T.w + 4, T.h + 4, Math.min(20, T.h / 2), A_('#ffffff', 0.13)); }
        cv.circle(P.x, P.y, 15, A_(C.black, 0.35)); cv.circle(P.x, P.y, P.down ? 8 : 10.5, '#ffffff');
    };
    /** the target a click at x, y goes to: the first drawn there, as a finger's tap */
    ui.under = (targets, x, y) => (targets || []).filter((t) => x >= t.x && x < t.x + t.w && y >= t.y && y < t.y + t.h)[0] || null;
    ui.scroll = function (dy) {
        if (!scrollOf) return false;
        const was = scrollOf.scroll;
        scrollOf.scroll = Math.max(0, Math.min(scrollMax, was + dy));
        return scrollOf.scroll !== was;
    };

    /* ---------- the player ---------- */
    /** 10 back or on: an open ring with an arrow's head, the seconds in it */
    function skipIcon(cv, cx, cy, sec) {
        const r = 24, on = sec > 0, k = on ? 1 : -1;
        cv.arc(cx, cy, r - 3, r, on ? 24 : 30, on ? 330 : 336, C.text, { round: true });
        cv.quad([[cx - k * 1, cy - r - 7], [cx - k * 1, cy - r + 10], [cx + k * 12, cy - r + 1.5], [cx + k * 12, cy - r + 1.5]].map((q) => [q[0] - k * 9, q[1]]), C.text);
        cv.text(String(Math.abs(sec)), cx, cy + 7, 19, C.text, center(B));
    }
    const ICON = {
        audio: (cv, x, y, c) => [8, 18, 28, 14, 22, 8].forEach((h, i) => cv.roundRect(x - 15.5 + i * 5.6, y - h / 2, 3, h, 1.5, c)),
        subs: (cv, x, y, c) => { cv.strokeRoundRect(x - 16, y - 12, 32, 24, 6, 2.6, c); cv.roundRect(x - 10, y + 2, 9, 3, 1.5, c); cv.roundRect(x + 1.5, y + 2, 9, 3, 1.5, c); cv.roundRect(x - 10, y - 4, 14, 3, 1.5, c); },
        fill: (cv, x, y, c) => [[1, -1], [-1, 1]].forEach((d) => { const X = x + d[0] * 12, Y = y + d[1] * 12; cv.line(x + d[0] * 3, y + d[1] * 3, X, Y, 2.8, c); cv.line(X, Y, X - d[0] * 9, Y, 2.8, c); cv.line(X, Y, X, Y - d[1] * 9, 2.8, c); }),
    };
    ui.drawPlayer = function (cv, A, fullH) {
        scrollOf = null; scrollMax = 0;
        mute = !!S.picker;
        player(cv, A, fullH);
        mute = false;
        if (S.picker) { ui.scrub = null; drawPicker(cv, A, fullH); }
        toast(cv, A); ui.volume(cv, A);
    };
    function player(cv, A, fullH) {
        ui.scrub = null;
        cv.fillRect(0, 0, W, fullH, C.black);
        const p = S.pb() || { state: 'idle' }, it = p.item, t = now();
        const allowed = env.pictureAllowed(), pic = env.videoReady() && typeof cv.video === 'function';
        const live = it && (p.state === 'playing' || p.state === 'buffering' || p.state === 'paused' || p.state === 'loading');
        const v = p.video, ar = v && v.w && v.h ? v.w / v.h : 16 / 9, how_ = S.view(), sar = W / fullH;
        // fit: whole; fill: as wide (or as high) as the screen, what hangs over is cut; zoom: a third closer still; auto: a film nearly as wide as the screen fills it
        const fills = how_ === 'fill' || how_ === 'zoom' || (how_ === 'auto' && ar >= 2.1), z = how_ === 'zoom' ? 1.34 : 1;
        const vw = (fills ? Math.max(W, fullH * ar) : W) * z, vh = (fills ? Math.max(fullH, W / ar) : fullH) * z;
        if (live && pic && allowed) cv.video(env.VID, Math.round((W - vw) / 2), Math.round((fullH - vh) / 2), Math.round(vw), Math.round(vh));
        const mid = fullH / 2, title = it ? (it.type === 'episode' ? clean(it.grandparentTitle || '') + '   ' + epTag(it) + '   ' + clean(it.title) : clean(it.title)) : '';

        // what the picture cannot say
        let head = null, sub = null;
        if (!it || p.state === 'idle') { head = 'Nothing playing'; sub = 'Choose a film or an episode.'; }
        else if (p.state === 'error') { head = 'This did not play'; sub = p.error || ''; }
        else if (p.state === 'loading') { head = 'Starting...'; sub = title; }
        else if (p.state === 'ended') { head = S.nextAt > t && p.next ? 'Next episode' : 'The end'; sub = S.nextAt > t && p.next ? '' : title; }
        else if (!allowed) { head = 'The picture is off while driving'; sub = 'The sound plays on. The picture comes back when the car is parked. For a passenger: Settings, Video while driving.'; }
        else if (!pic) { head = 'Waiting for the picture...'; sub = 'This needs a GPU renderer that shows video (mgu-render, from the MGU Store).'; }
        
        const ended = p.state === 'ended', counting = ended && S.nextAt > t && p.next, busy = !!it && (p.state === 'loading' || (p.state === 'buffering' && !head));
        const show = !!it && (t < S.overlayUntil || p.state === 'paused' || !allowed || ended || p.state === 'error');
        // (with the controls up the words stand above them; while it loads, a ring turns around the play button's place)
        if (head && p.state !== 'loading') {
            const hy = show ? mid - 128 : mid - 24;
            cv.text(head, W / 2, hy, 32, C.text, center(B));
            if (sub) wrap(cv, sub, 19, 980, M, 2).forEach((l, i) => cv.text(l, W / 2, hy + 36 + i * 26, 19, C.grey, center(M)));
        }
        if (busy) {
            const a = (Math.floor(now() / 80) * 24) % 360;
            cv.arc(W / 2, mid, 51, 56, a, a + 270, C.text, { round: true });
            const say = p.state === 'loading' ? (show ? '' : title) : p.waiting ? 'Weak connection: it goes on by itself' : '';
            if (say) cv.text(fit(cv, say, 20, 980, M), W / 2, mid + 100, 20, C.text, center(M));
        }
        // why a film that plays is silent or dark, said over it
        const au = env.audio();
        const trouble = p.state !== 'playing' ? null : p.audioError ? 'No sound: ' + p.audioError : au.taken ? 'No sound: another app has the car\'s speakers'
            : au.error ? 'No sound: ' + au.error : p.videoError && allowed ? 'No picture: ' + p.videoError : null;
        if (trouble) {
            const s = fit(cv, trouble, 18, W - 500, M), sw = cv.textWidth(s, 18, M) + 48;
            cv.roundRect((W - sw) / 2, A.y + 4, sw, 40, 20, A_(C.black, 0.72));
            cv.text(s, W / 2, A.y + 30, 18, C.amber, center(M));
        }

        const sub_ = () => {
            // the subtitle on now, over the controls' shade
            const line = live && allowed && (p.state === 'playing' || p.state === 'paused') ? S.cueAt(S.position()) : null;
            if (line) {
                const up = t < S.overlayUntil || p.state === 'paused' ? 178 : 36, rows = [], fs = { small: 26, large: 42 }[env.subsize && env.subsize()] || 32, lh = Math.round(fs * 1.31);
                clean(line.replace(/\n/g, ' | ')).split(' | ').forEach((l) => wrap(cv, l, fs, W - 400, B, 2).forEach((x) => rows.push(x)));
                rows.slice(0, 4).forEach((l, i, r) => {
                    // white with a dark edge, no box: the film stays whole
                    const y = fullH - up - (r.length - 1 - i) * lh;
                    [[-2, 0], [2, 0], [0, -2], [0, 2], [-1.5, -1.5], [1.5, -1.5], [-1.5, 1.5], [1.5, 1.5], [0, 4]].forEach((q) => cv.text(l, W / 2 + q[0], y + q[1], fs, A_(C.black, 0.75), center(B)));
                    cv.text(l, W / 2, y, fs, C.text, center(B));
                });
            }
        };
        // a tap shows or hides the controls; two quick ones on the left or right third skip 10 s back or on, in the middle pause
        const toggle = () => ['l', 'm', 'r'].forEach((side, i) => btn(cv, 'p_pic' + side, [0, 0.3, 0.7][i] * W, 0, [0.3, 0.4, 0.3][i] * W, fullH, () => {
            const was = taps; taps = { side, at: now() };
            if (was && was.side === side && now() - was.at < 380) { taps = null; S.overlayUntil = was.shown ? S.overlayUntil : 0; if (side === 'm') S.pauseResume(); else { S.skip(side === 'l' ? -10 : 10); flash = { side, at: now() }; } return; }
            taps.shown = now() < S.overlayUntil; S.overlayUntil = taps.shown ? 0 : now() + 6000;
        }, 0));
        if (flash && t - flash.at < 700) { const fx = flash.side === 'l' ? W * 0.16 : W * 0.84; cv.circle(fx, mid, 54, A_(C.black, 0.45)); skipIcon(cv, fx, mid, flash.side === 'l' ? -10 : 10); }
        if (!show) { sub_(); if (!it) back(cv, A.x, A.y); toggle(); return; }

        // (the second tap of a double one comes as the controls appear under the finger: it is still the picture's)
        if (taps && !taps.shown && now() - taps.at < 380) toggle();
        // the top: back (it plays on, small, in the menu), and stop
        cv.gradientRect(0, 0, W, 130, [[0, A_(C.black, 0.55)], [1, A_(C.black, 0)]]);
        back(cv, A.x, A.y);
        cv.circle(A.right - 26, A.y + 26, 26, A_('#3a3a3c', 0.8)); cv.line(A.right - 35, A.y + 17, A.right - 17, A.y + 35, 3.2, C.text); cv.line(A.right - 17, A.y + 17, A.right - 35, A.y + 35, 3.2, C.text);
        btn(cv, 'p_stop', A.right - 52, A.y, 52, 52, () => S.stop(), 26);

        // the foot: what plays, the bar, the times
        const bary = A.bottom - 44, ty = bary - 30;
        cv.gradientRect(0, bary - 210, W, fullH - bary + 210, [[0, A_(C.black, 0)], [0.55, A_(C.black, 0.6)], [1, A_(C.black, 0.85)]]);
        sub_();
        // (whole seconds: the bar then changes once a second, and no frame is sent in between)
        const pos = Math.floor(S.position()), d = p.duration || 0, bx = A.x, bw = A.right - A.x;
        // the buttons at the right end of the title's line: the next episode, sound, subtitles, zoom
        let rx = A.right;
        const round = (key, icon, on, fn) => { rx -= 56; cv.circle(rx + 28, ty - 12, 26, on ? C.accent : A_('#3a3a3c', 0.8)); ICON[icon](cv, rx + 28, ty - 12, on ? C.ink : C.text); btn(cv, key, rx + 2, ty - 38, 52, 52, fn, 26); rx -= 8; };
        if (p.video) { round('p_fill', 'fill', S.view() === 'fill' || S.view() === 'zoom', () => S.nextView()); round('p_subs', 'subs', !!p.subtitle, () => S.chooseSubtitles()); }
        if ((p.tracks || []).filter((x) => x.type === 'audio' && x.ok).length > 1) round('p_audio', 'audio', false, () => S.chooseAudio());
        if (p.next && !counting) { const nw = pillW(cv, 'Next episode', 18); rx -= nw + 4; pill(cv, 'p_next', rx, ty - 38, nw, 52, 'Next episode', () => S.playNext(), { fill: A_('#3a3a3c', 0.8), size: 18 }); }
        const ep = it.type === 'episode', tw = rx - A.x - 30;
        if (ep) cv.text(fit(cv, clean(it.grandparentTitle || '') + '   ' + epTag(it), 18, tw, M), bx, ty - 34, 18, '#c7c7cc', M);
        cv.text(fit(cv, it.title || (ep ? 'Episode ' + it.index : ''), 30, tw, B), bx, ty, 30, C.text, B);
        cv.roundRect(bx, bary - 3, bw, 7, 3.5, A_(C.text, 0.28));
        if (d) {
            const f = Math.max(0, Math.min(1, pos / d));
            cv.roundRect(bx, bary - 3, Math.max(7, bw * f), 7, 3.5, C.text); cv.circle(Math.max(bx + 9, Math.min(bx + bw - 9, bx + bw * f)), bary + 0.5, 9, C.text);
            ui.scrub = { x: bx - 14, y: bary - 14, w: bw + 28, h: 58, x0: bx, bw, dur: d };
        }
        cv.text(hms(pos), bx, bary + 32, 17, C.text, B);
        cv.text(d ? '-' + hms(d - pos) : '', A.right, bary + 32, 17, '#c7c7cc', right(B));
        // what it plays from, and how much of it is here already: while it is paused, or when something is wrong with the subtitles
        const how = p.subError ? p.subError : p.state !== 'paused' ? '' : [p.how, p.speed ? Math.round(p.speed / 1000) + ' Mbit/s' : null].filter(Boolean).join('   ');
        if (how) cv.text(fit(cv, how, 16, bw - 300, M), W / 2, bary + 32, 16, C.grey, center(M));

        // the middle: back, pause, on
        const cx = W / 2, cy = mid;
        if (counting) {
            const left = Math.ceil((S.nextAt - t) / 1000);
            cv.text(fit(cv, epTag(p.next) + '   ' + clean(p.next.title), 24, 900, B), cx, cy - 36, 24, C.text, center(B));
            const lb = 'Play now   ' + Math.min(NEXT_S, left), w1 = Math.ceil(cv.textWidth('Play now   ' + NEXT_S, 22, B)) + 86;
            playBtn(cv, 'p_nextnow', cx - w1 - 7, cy, lb, () => S.playNext());
            pill(cv, 'p_nextno', cx + 7, cy, 150, 58, 'Cancel', () => S.cancelNext(), { size: 21, fill: A_('#3a3a3c', 0.9) });
        } else {
            cv.circle(cx, cy, 46, A_(C.black, 0.4)); cv.circle(cx - 170, cy, 40, A_(C.black, 0.4)); cv.circle(cx + 170, cy, 40, A_(C.black, 0.4));
            skipIcon(cv, cx - 170, cy, -10); btn(cv, 'p_back10', cx - 212, cy - 42, 84, 84, () => S.skip(-10), 42);
            if (PLAYS.indexOf(p.state) >= 0) { cv.roundRect(cx - 17, cy - 22, 12, 44, 3, C.text); cv.roundRect(cx + 5, cy - 22, 12, 44, 3, C.text); } else tri(cv, cx - 14, cy, 23, C.text);
            btn(cv, 'p_play', cx - 50, cy - 50, 100, 100, () => S.pauseResume(), 50);
            skipIcon(cv, cx + 170, cy, 30); btn(cv, 'p_fwd30', cx + 128, cy - 42, 84, 84, () => S.skip(30), 42);
        }
        toggle();
    }
    const PLAYS = ['loading', 'playing', 'buffering'];

    return ui;
}

module.exports = { createUi, clean, hms, dur, epTag, C, RAIL_W };
