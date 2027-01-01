'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * stremio.js - what the Stremio service asks: the account (api.strem.io: sign-in by link, profiles, add-ons, the library with where each title
 * was left) and the add-ons themselves (catalogs, titles, streams, subtitles), by Stremio's public add-on protocol.
 *
 *   const sm = createStremio({ nx, log, now });
 *   sm.linkCreate() -> { code, link }        sm.linkRead(code) -> the account's key, or null while nobody entered it
 *   sm.user(key) -> { name, face, profiles: [{ id, name, locked, face }] }      sm.profileKey(key, id, pin) -> that profile's own key
 *   sm.use({ key, master }) / sm.use(null)
 *   sm.sections() sm.home() sm.section(key, q) sm.children(key, of) sm.meta(key) sm.search(q)
 *   sm.streams(key, want) -> { list, skipped }   best first for the wanted quality; an entry's address stays in here (stream(key, id))
 *   sm.subtitles(key, stream) -> [{ id, lang, name }]     sm.subtitleCues(key, id) -> [[start, end, text]]
 *   sm.next(key) -> the episode after this one            sm.progress(key) -> the book-keeper of one play (begin, at, done)
 *   sm.setWatched(key, on)        sm.image(url) -> Buffer
 *
 * Keys: m~type~id (a film), s~type~id (a show), n~type~id~season, e~type~id~videoId; each part URI-encoded.
 * Nothing here logs a key, an add-on's address or a stream's address: an add-on's address can hold the owner's debrid key.
 *
 * The library is written as Stremio's own apps do (stremio-core, library_item.rs, models/player.rs): only the title that plays, read again just
 * before the first write, its other fields kept. Plain Node 8.
 */
const crypto = require('crypto');
const qs = require('querystring');
const zlib = require('zlib');

const API = 'https://api.strem.io/api/', LINK = 'https://link.stremio.com/api/v2/';
const CINEMETA = 'https://v3-cinemeta.strem.io/manifest.json', OPENSUBS = 'https://opensubtitles-v3.strem.io/manifest.json';
const WATCHED = 0.7, CREDITS = 0.9;             // stremio-core's: seen from here on; over from here on
const KEY = /^(?:[ms](?:~[A-Za-z0-9%._!*'()-]{1,160}){2}|[ne](?:~[A-Za-z0-9%._!*'()-]{1,160}){3})$/;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) StremioCar/1';
/** the wanted quality: the largest picture, and about how much a second the road's connection should carry */
const WANT = { auto: { h: 1080, kbps: 12000 }, best: { h: 2160, kbps: 60000 }, '1080': { h: 1080, kbps: 25000 }, '720': { h: 720, kbps: 6000 }, low: { h: 480, kbps: 2500 } };

const enc = encodeURIComponent, dec = decodeURIComponent;
const mk = function (k) { return [k].concat(Array.prototype.slice.call(arguments, 1).map((x) => enc(String(x)))).join('~'); };
const isKey = (k) => KEY.test(String(k));
function parse(k) {
    if (!isKey(k)) throw new Error('not a title');
    const p = String(k).split('~').map(dec);
    return { k: p[0], type: p[1], id: p[2], x: p[3] };
}
const num = (v) => { const n = Number(v); return v != null && v !== '' && isFinite(n) ? n : null; };
const text = (s, n) => String(s == null ? '' : s).replace(/&apos;|&#39;/g, '\'').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/<[^>]{1,80}>/g, '').replace(/\s+/g, ' ').trim().slice(0, n || 300);
const year = (m) => { const x = /\d{4}/.exec(String(m.releaseInfo || m.year || m.released || '')); return x ? Number(x[0]) : null; };
const pic = (u) => (/^https?:\/\/[^\s]{4,600}$/.test(String(u || '')) ? String(u) : null);
/** "142 min", "2h 22min", "45m" in seconds */
function runtime(s) { const h = /(\d+)\s*h/i.exec(s || ''), m = /(\d+)\s*m/i.exec(s || ''); return h || m ? (h ? h[1] * 3600 : 0) + (m ? m[1] * 60 : 0) : /^\d+$/.test(String(s || '').trim()) ? Number(s) * 60 : null; }
const kindOf = (type) => (type === 'series' || /series|anime|channel/.test(type) ? 'show' : 'movie');

/* ---------- the watched marks of a show: "<id of the last seen>:<its place>:<zlib bits, base64>" (stremio-watched-bitfield) ---------- */
/** the marks as an array of booleans by ids' order, or null when they cannot be read safely (then nothing is written over them) */
function marksRead(s, ids) {
    if (!s) return ids.map(() => false);
    const p = String(s).split(':');
    if (p.length < 3) return null;
    let bits;
    try { bits = zlib.inflateSync(Buffer.from(p.pop(), 'base64')); } catch (e) { return null; }
    const len = Number(p.pop()), anchor = ids.indexOf(p.join(':'));
    if (!isFinite(len) || anchor < 0) return null;
    const off = len - anchor - 1;
    return ids.map((id, i) => { const j = i + off; return j >= 0 && j < bits.length * 8 && ((bits[j >> 3] >> (j & 7)) & 1) === 1; });
}
function marksWrite(seen, ids) {
    const bits = Buffer.alloc(Math.ceil(ids.length / 8));
    let last = 0;
    seen.forEach((on, i) => { if (on) { bits[i >> 3] |= 1 << (i & 7); last = i; } });
    return ids[last] + ':' + (last + 1) + ':' + zlib.deflateSync(bits, { level: 6 }).toString('base64');
}

/* ---------- a stream an add-on offers, from what its text says ---------- */
function readStream(s, seconds) {
    const b = s.behaviorHints || {}, t = [s.name, s.title, s.description, b.filename].filter(Boolean).join(' \n ');
    const res = /2160p?|\b4k\b|\buhd\b/i.test(t) ? 2160 : /1440p/i.test(t) ? 1440 : /1080[pi]?|full ?hd/i.test(t) ? 1080 : /720p?/i.test(t) ? 720 : /576p|480p|\bsd\b|dvdrip/i.test(t) ? 480 : 0;
    const codec = /x\.?265|h\.?265|hevc/i.test(t) ? 'hevc' : /\bav1\b/i.test(t) ? 'av1' : /x\.?264|h\.?264|\bavc\b/i.test(t) ? 'h264' : /xvid|divx|vp9/i.test(t) ? 'other' : null;
    const hdr = /\bhdr(10)?\+?\b|dolby ?vision|\bdovi\b|\bdv\b|\bhlg\b/i.test(t);
    let size = num(b.videoSize);
    if (!size) { const m = /(\d+(?:[.,]\d+)?)\s*(gi?b|mi?b)\b/i.exec(t); if (m) size = Number(m[1].replace(',', '.')) * (/^g/i.test(m[2]) ? 1073741824 : 1048576); }
    const kbps = size && seconds ? Math.round(size * 8 / seconds / 1000) : null;
    const flags = t.match(/\ud83c[\udde6-\uddff]\ud83c[\udde6-\uddff]/g) || [];
    return {
        res, codec, hdr, size: size ? Math.round(size) : null, kbps,
        ten: /hi10|10.?bit/i.test(t), cached: !/\[(rd|ad|pm|dl|tb|oc)[^\]]*download\]|uncached|⏳|⬇/i.test(t),
        cam: /\b(hd)?cam(rip)?\b|telesync|\bhdts\b|\bts\b(?!\w)/i.test(t) && !/web|blu/i.test(t), threeD: /\b3d\b|\bh?-?sbs\b/i.test(t),
        foreign: flags.length > 0 && !/🇬🇧|🇺🇸/.test(t) && !/\beng|multi|dual/i.test(t),
        sound: /truehd/i.test(t) ? 'TrueHD' : /\bdts/i.test(t) ? 'DTS' : /\bddp|e-?ac-?3|dd\+/i.test(t) ? 'DD+' : /\bac-?3|\bdd[ .]?5/i.test(t) ? 'Dolby' : /\baac/i.test(t) ? 'AAC' : null,
    };
}
/** higher is better for what is wanted; the car decodes H.264 (8 bits) and H.265, not AV1 */
function score(r, want) {
    let s = 0;
    if (!r.cached) s -= 5000;
    if (r.codec === 'av1' || r.codec === 'other' || (r.codec === 'h264' && r.ten)) s -= 3000;
    if (r.cam) s -= 1500;
    if (r.threeD) s -= 1200;
    if (r.foreign) s -= 400;
    s += r.res === 0 ? 300 : r.res <= want.h ? r.res : want.h - (r.res - want.h) * 0.6;
    if (r.kbps) s += r.kbps > want.kbps ? -Math.min(900, 250 * (r.kbps / want.kbps - 1) + 120) : Math.min(120, 120 * r.kbps / want.kbps); else s -= 60;
    if (r.hdr) s -= 260;                       // shown without HDR's tone mapping: greyish
    if (r.codec === 'hevc') s -= 40;
    return s;
}

/** SRT or WebVTT in cues [start s, end s, text] */
function cues(buf) {
    const t = buf.toString('utf8').replace(/^﻿/, '').replace(/\r\n?/g, '\n'), out = [];
    const at = (x) => { const p = x.replace(',', '.').split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p[0] * 60 + p[1]; };
    t.split(/\n{2,}/).forEach((b) => {
        const m = /(\d{1,2}:)?(\d{1,2}:\d{2}[.,]\d{1,3})\s*-->\s*((?:\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3})[^\n]*\n([\s\S]+)/.exec(b);
        if (!m) return;
        const a = at((m[1] || '') + m[2]), e = at(m[3]), s = m[4].replace(/<[^>]{1,60}>|\{\\[^}]{1,60}\}/g, '').split('\n').map((l) => l.trim()).filter(Boolean).slice(0, 4).join('\n').slice(0, 400);
        if (isFinite(a) && isFinite(e) && e > a && s) out.push([Math.round(a * 1000) / 1000, Math.round(e * 1000) / 1000, s]);
    });
    return out.sort((x, y) => x[0] - y[0]).slice(0, 6000);
}

const LANGS = { eng: 'English', en: 'English', ara: 'Arabic', ar: 'Arabic', urd: 'Urdu', fas: 'Persian', per: 'Persian', pus: 'Pashto', spa: 'Spanish', es: 'Spanish', fre: 'French', fra: 'French', fr: 'French', ger: 'German', deu: 'German', de: 'German',
    ita: 'Italian', it: 'Italian', por: 'Portuguese', pob: 'Portuguese (BR)', pt: 'Portuguese', hin: 'Hindi', hi: 'Hindi', kor: 'Korean', ko: 'Korean', jpn: 'Japanese', ja: 'Japanese', chi: 'Chinese', zho: 'Chinese', rus: 'Russian', ru: 'Russian', tur: 'Turkish', nld: 'Dutch', dut: 'Dutch', pol: 'Polish', swe: 'Swedish', und: 'Unknown' };
const langName = (l) => LANGS[String(l || '').toLowerCase()] || (l ? String(l).slice(0, 12) : 'Unknown');

function createStremio(o) {
    const nx = o.nx, log = o.log || (() => {}), now = o.now || Date.now, apiBase = o.api || API, linkBase = o.link || LINK;
    let acc = null, gen = 0;
    const keep = {};         // name -> { at, v } : lists asked lately
    const fail = (msg, code) => Object.assign(new Error(msg), { code });
    const wire = (e) => {
        const c = String(e && e.code || '');
        if (c === 'ENOTFOUND' || c === 'EAI_AGAIN' || c === 'EHOSTUNREACH' || c === 'ENETUNREACH' || c === 'ESERVFAIL') return fail('no connection to the internet right now', 'EOFFLINE');
        return e;
    };
    /** JSON from an address; the address is never in an error */
    async function json(r, what) {
        let a;
        try { a = await nx.request(Object.assign({ timeoutMs: 15000, maxBytes: 16 * 1024 * 1024 }, r, { headers: Object.assign({ 'User-Agent': UA, Accept: 'application/json' }, r.headers || {}) })); }
        catch (e) { throw wire(e); }
        if (a.status < 200 || a.status >= 300) throw Object.assign(fail((what || 'the server') + ' answered HTTP ' + a.status, 'EHTTP'), { status: a.status });
        try { return JSON.parse(a.body.toString('utf8')); } catch (e) { throw fail((what || 'the server') + ' gave no readable answer', 'EFORMAT'); }
    }
    async function api(method, body) {
        const j = await json({ method: 'POST', url: apiBase + method, body, timeoutMs: 25000 }, 'Stremio');
        if (j && j.error) {
            const m = text(j.error.message || j.error, 120);
            throw fail(/session|auth/i.test(m) ? 'Stremio refused the sign-in: sign in again' : 'Stremio: ' + m, /session|auth/i.test(m) ? 'EAUTH' : 'EAPI');
        }
        if (!j || j.result === undefined) throw fail('Stremio gave no answer', 'EFORMAT');
        return j.result;
    }
    const need = () => { if (!acc) throw fail('not signed in', 'EAUTH'); return acc; };
    /** a list kept ms, asked once at a time */
    function kept(name, ms, get) {
        const k = keep[name];
        if (k && (k.p || now() - k.at < ms)) return k.p || Promise.resolve(k.v);
        const g = gen, e = keep[name] = { at: now(), v: null, p: null };
        e.p = get().then((v) => { if (g === gen && keep[name] === e) { e.at = now(); e.v = v; e.p = null; } return v; }, (x) => { if (keep[name] === e) delete keep[name]; throw x; });
        const names = Object.keys(keep);
        if (names.length > 80) names.filter((n) => !keep[n].p && n !== name).sort((a, b) => keep[a].at - keep[b].at).slice(0, 30).forEach((n) => delete keep[n]);
        return e.p;
    }

    /* ---------- the sign-in ---------- */
    async function linkCreate() {
        const r = (await json({ url: linkBase + 'create?type=Create' }, 'Stremio')).result;
        if (!r || !r.code || !r.link) throw fail('Stremio gave no code', 'EFORMAT');
        return { code: String(r.code), link: String(r.link) };
    }
    async function linkRead(code) {
        const j = await json({ url: linkBase + 'read?type=Read&code=' + enc(code) }, 'Stremio');
        return j && j.result && j.result.authKey ? String(j.result.authKey) : null;
    }
    /** a profile's picture, as Stremio's own apps find it: its Gravatar, or one of Stremio's twelve, by number */
    function face(p) {
        const g = /(?:^|\/avatar\/)([0-9a-f]{64})(?:[.?]|$)/.exec(String(p.gravatar || p.gravatar_hash || '')), n = p.avatar;
        if (g) return 'https://gravatar.com/avatar/' + g[1] + '?s=256&r=g&d=404';
        return n !== null && n !== '' && Number(n) >= 0 && Number(n) <= 11 && Number(n) % 1 === 0 ? 'https://www.stremio.com/images/avatars/avatar-' + Number(n) + '.png' : pic(n);
    }
    async function user(key) {
        const u = await api('getUser', { type: 'GetUser', authKey: key }), pp = u.premiumPrefs || {}, ps = pp.userProfiles || u.userProfiles || {};
        const list = (Array.isArray(ps) ? ps.map((p, i) => [p.id || p._id || String(i), p]) : Object.keys(ps).map((id) => [id, ps[id]]))
            .filter((x) => x[1] && typeof x[1] === 'object').map((x) => ({ id: String(x[0]), name: text(x[1].name || 'Profile', 40), locked: !!x[1].pin, face: face(x[1]) || pic(u.avatar) }));
        return { name: text(u.fullname || (u.email ? String(u.email).split('@')[0] : '') || 'Stremio', 40), face: pic(u.avatar), profiles: list };
    }
    async function profileKey(key, id, pin) {
        const r = await api('premiumPrefs/authenticateProfile', { type: 'AuthenticateProfile', authKey: key, profileId: String(id), pin: pin || null });
        if (!r || !r.authKey) throw fail('Stremio did not open that profile', 'EAPI');
        return String(r.authKey);
    }
    function use(a) { acc = a && a.key ? { key: String(a.key), master: String(a.master || a.key) } : null; gen++; Object.keys(keep).forEach((k) => delete keep[k]); streamsOf.clear(); subsOf.clear(); }

    /* ---------- the add-ons ---------- */
    const base = (t) => String(t).replace(/\/manifest\.json(\?.*)?$/, '');
    const shape = (l) => (l || []).filter((a) => a && a.manifest && /^https?:\/\//.test(a.transportUrl || '')).map((a) => ({ m: a.manifest, url: base(a.transportUrl) }));
    const res = (a, name) => (a.m.resources || []).filter((r) => r === name || (r && r.name === name))[0];
    function addons() {
        return kept('addons', 30 * 60000, async () => {
            const a = need(), ask = (key) => api('addonCollectionGet', { type: 'AddonCollectionGet', authKey: key, update: true }).then((r) => shape(r.addons));
            let list = await ask(a.key);
            // a profile without streams of its own uses the account's
            if (a.master !== a.key && !list.some((x) => res(x, 'stream'))) { try { const more = await ask(a.master); if (more.some((x) => res(x, 'stream'))) list = more; } catch (e) { log('the account\'s add-ons: ' + e.message); } }
            for (const u of [CINEMETA, OPENSUBS]) if (!list.some((x) => x.url === base(u))) { try { list.push({ m: await json({ url: u }, 'an add-on'), url: base(u) }); } catch (e) { /* without it */ } }
            log('add-ons: ' + list.length + ', with streams ' + list.filter((x) => res(x, 'stream')).length);
            return list;
        });
    }
    /** does the add-on answer resource name for this type and id */
    function takes(a, name, type, id) {
        const r = res(a, name);
        if (!r) return false;
        const types = r.types || a.m.types, pre = r.idPrefixes || (typeof r === 'string' || !r.types ? a.m.idPrefixes : null);
        return (!types || types.indexOf(type) >= 0) && (!pre || !pre.length || pre.some((p) => String(id).indexOf(p) === 0));
    }
    const ask = (a, name, type, id, extra, ms) => json({ url: a.url + '/' + name + '/' + enc(type) + '/' + enc(id) + (extra ? '/' + extra : '') + '.json', timeoutMs: ms || 15000 }, text(a.m.name, 30) || 'an add-on');

    /* ---------- the library ---------- */
    const library = () => kept('library', 90000, async () => {
        const l = await api('datastoreGet', { authKey: need().key, collection: 'libraryItem', ids: [], all: true }), by = {};
        (l || []).forEach((x) => { if (x && x._id) by[x._id] = x; });
        return by;
    });
    const put = (x) => api('datastorePut', { authKey: need().key, collection: 'libraryItem', changes: [x] }).then(() => { const k = keep.library; if (k && k.v) k.v[x._id] = x; });
    const inLib = (x) => !x.removed && !x.temp && x.type !== 'other';
    const se = (vid) => { const m = /:(\d+):(\d+)$/.exec(String(vid || '')); return m ? { parentIndex: Number(m[1]), index: Number(m[2]) } : {}; };

    /** a title for the app; x: its library entry */
    function view(m, type, x) {
        const show = kindOf(type) === 'show', s = (x && x.state) || {};
        const it = { key: mk(show ? 's' : 'm', type, m.id || m._id), type: show ? 'show' : 'movie', title: text(m.name, 120), year: year(m), thumb: pic(m.poster), art: pic(m.background) };
        if (!show) { it.duration = num(s.duration) ? s.duration / 1000 : runtime(m.runtime); it.viewOffset = (num(s.timeOffset) || 0) / 1000; it.viewCount = num(s.timesWatched) || 0; }
        if (m.description) it.summary = text(m.description, 1200);
        if (num(m.imdbRating)) it.rating = num(m.imdbRating);
        return it;
    }
    /** a show's place in "continue watching": its episode */
    function resumeOf(x) {
        const s = x.state || {};
        if (kindOf(x.type) !== 'show' || !s.video_id) return view(x, x.type, x);
        return Object.assign({ key: mk('e', x.type, x._id, s.video_id), type: 'episode', title: '', grandparentKey: mk('s', x.type, x._id), grandparentTitle: text(x.name, 120), grandparentThumb: pic(x.poster),
            thumb: pic(x.poster), duration: (num(s.duration) || 0) / 1000 || null, viewOffset: s.timeOffset > 1000 ? s.timeOffset / 1000 : 0, viewCount: 0 }, se(s.video_id));
    }
    const mtime = (x) => Date.parse(x._mtime) || 0, ctime = (x) => Date.parse(x._ctime) || 0;

    /* ---------- what the app's pages ask ---------- */
    async function catalogs() {
        const out = [];
        (await addons()).forEach((a) => (a.m.catalogs || []).forEach((c) => {
            if (!c || !c.id || !c.type || /^(tv|channel|other)$/.test(c.type)) return;
            const ex = c.extra || (c.extraSupported || []).map((n) => ({ name: n, isRequired: (c.extraRequired || []).indexOf(n) >= 0 }));
            out.push({ a, c, extra: ex, browse: !ex.some((e) => e.isRequired), search: ex.some((e) => e.name === 'search'), skip: ex.some((e) => e.name === 'skip') });
        }));
        return out;
    }
    const catKey = (x) => 'cat~' + enc(x.a.m.id || x.a.url.length) + '~' + enc(x.c.type) + '~' + enc(x.c.id);
    async function sections() {
        const many = (t) => (kindOf(t) === 'show' ? 'shows' : 'movies');
        return [{ key: 'lib~movie', title: 'My movies', type: 'movie', lib: true }, { key: 'lib~show', title: 'My shows', type: 'show', lib: true }]
            .concat((await catalogs()).filter((x) => x.browse).slice(0, 60).map((x) => ({ key: catKey(x), title: text(x.c.name || x.c.id, 30) + ' ' + many(x.c.type), type: kindOf(x.c.type), from: text(x.a.m.name, 30) })));
    }
    async function home() {
        const r = await Promise.all([sections(), library()]), all = Object.keys(r[1]).map((id) => r[1][id]);
        const deck = all.filter((x) => x.type !== 'other' && (!x.removed || x.temp) && x.state && x.state.timeOffset > 0).sort((a, b) => mtime(b) - mtime(a)).slice(0, 24).map(resumeOf);
        let recent = all.filter(inLib).sort((a, b) => ctime(b) - ctime(a)).slice(0, 40).map((x) => view(x, x.type, x)), label = 'My library';
        if (!recent.length) { const c = r[0].filter((s) => !s.lib)[0]; if (c) { label = c.title; recent = (await section(c.key, {})).items.slice(0, 24); } }
        return { sections: r[0], deck, recent, label };
    }
    async function section(key, q) {
        const lib = await library().catch((e) => { if (/^lib/.test(key)) throw e; return {}; }), start = Math.max(0, num(q.start) || 0);
        if (/^lib~/.test(key)) {
            const want = key === 'lib~show' ? 'show' : 'movie', l = Object.keys(lib).map((id) => lib[id]).filter((x) => inLib(x) && kindOf(x.type) === want && !(q.unwatched && x.state && x.state.timesWatched > 0));
            const nm = (x) => text(x.name).toLowerCase().replace(/^(the|a|an) /, '');
            l.sort(q.sort === 'added' ? (a, b) => ctime(b) - ctime(a) : q.sort === 'year' ? (a, b) => (year(b) || 0) - (year(a) || 0) : q.sort === 'viewed' ? (a, b) => (Date.parse(b.state && b.state.lastWatched) || 0) - (Date.parse(a.state && a.state.lastWatched) || 0)
                : (a, b) => (nm(a) < nm(b) ? -1 : nm(a) > nm(b) ? 1 : 0));
            return { total: l.length, start, items: l.slice(start, start + (num(q.size) || 60)).map((x) => view(x, x.type, x)) };
        }
        const c = (await catalogs()).filter((x) => x.browse && catKey(x) === key)[0];
        if (!c) throw fail('this catalog is gone: refresh', 'ENOCAT');
        if (start && !c.skip) return { total: start, start, items: [] };
        const m = ((await kept('cat|' + key + '|' + start, 20 * 60000, () => ask(c.a, 'catalog', c.c.type, c.c.id, start ? 'skip=' + start : null))).metas || []).filter((x) => x && x.id);
        return { total: start + m.length + (c.skip && m.length >= 20 ? 1 : 0), start, open: true, items: m.map((x) => view(x, x.type || c.c.type, lib[x.id])) };
    }
    async function search(q) {
        const list = (await catalogs()).filter((x) => x.search).slice(0, 8), lib = await library().catch(() => ({})), seen = {}, out = [];
        const r = await Promise.all(list.map((c) => ask(c.a, 'catalog', c.c.type, c.c.id, 'search=' + enc(q), 10000).then((j) => (j.metas || []).slice(0, 12).map((m) => view(m, m.type || c.c.type, lib[m.id])), () => [])));
        const most = Math.max.apply(null, r.map((x) => x.length).concat(0));
        for (let i = 0; i < most; i++) r.forEach((x) => { if (x[i] && !seen[x[i].key]) { seen[x[i].key] = true; out.push(x[i]); } });
        return out.slice(0, 40);
    }
    function title(type, id) {
        return kept('meta|' + type + '|' + id, 30 * 60000, async () => {
            const l = (await addons()).filter((a) => takes(a, 'meta', type, id));
            let last = null;
            for (const a of l) { try { const m = (await ask(a, 'meta', type, id)).meta; if (m && m.id) return m; } catch (e) { last = e; } }
            throw last || fail('no add-on knows this title', 'ENOMETA');
        });
    }
    /** a show's episodes in Stremio's own order (season, episode, date): the order its watched marks count in */
    const ordered = (m) => (m.videos || []).filter((v) => v && v.id).map((v) => ({ id: String(v.id), s: num(v.season), e: num(v.episode) !== null ? num(v.episode) : num(v.number), t: Date.parse(v.released || v.firstAired) || null, v }))
        .sort((a, b) => ((a.s === null ? -1 : a.s) - (b.s === null ? -1 : b.s)) || ((a.e === null ? -1 : a.e) - (b.e === null ? -1 : b.e)) || ((a.t || 0) - (b.t || 0)));
    const out = (x) => x.t === null || x.t <= now();        // (not out yet: no stream of it)
    function episode(m, type, x, lib, seen) {
        const s = (lib && lib.state) || {};
        return { key: mk('e', type, m.id, x.id), type: 'episode', title: text(x.v.name || x.v.title || 'Episode ' + x.e, 120), index: x.e, parentIndex: x.s, summary: text(x.v.overview || x.v.description, 1200), thumb: pic(x.v.thumbnail),
            grandparentKey: mk('s', type, m.id), grandparentTitle: text(m.name, 120), grandparentThumb: pic(m.poster), parentKey: mk('n', type, m.id, x.s), parentTitle: x.s === 0 ? 'Specials' : 'Season ' + x.s,
            duration: s.video_id === x.id && num(s.duration) ? s.duration / 1000 : runtime(m.runtime), viewOffset: s.video_id === x.id && s.timeOffset > 1000 ? s.timeOffset / 1000 : 0, viewCount: seen ? 1 : 0 };
    }
    async function children(key, of) {
        const k = parse(of || key), m = await title(k.type, k.id), lib = (await library().catch(() => ({})))[k.id], l = ordered(m), ids = l.map((x) => x.id);
        const seen = marksRead(lib && lib.state && lib.state.watched, ids) || ids.map(() => false);
        if (of) { const s = Number(parse(key).x); return l.map((x, i) => (x.s === s && out(x) ? episode(m, k.type, x, lib, seen[i]) : null)).filter(Boolean); }
        const by = {};
        l.forEach((x, i) => { if (!out(x) || x.s === null) return; const c = by[x.s] || (by[x.s] = { n: 0, w: 0 }); c.n++; if (seen[i]) c.w++; });
        return Object.keys(by).map(Number).sort((a, b) => (a || 1e6) - (b || 1e6)).map((s) => ({ key: mk('n', k.type, k.id, s), type: 'season', title: s ? 'Season ' + s : 'Specials', index: s, leafCount: by[s].n, viewedLeafCount: by[s].w,
            thumb: pic(m.poster), now: !!(lib && lib.state && lib.state.video_id && l.some((x) => x.s === s && x.id === lib.state.video_id)), parentKey: mk('s', k.type, k.id), parentTitle: text(m.name, 120), parentThumb: pic(m.poster) }));
    }
    async function meta(key) {
        const k = parse(key), m = await title(k.type, k.id), lib = (await library().catch(() => ({})))[k.id];
        let it;
        if (k.k === 'e') {
            const l = ordered(m), i = l.findIndex((x) => x.id === k.x), seen = marksRead(lib && lib.state && lib.state.watched, l.map((x) => x.id)) || [];
            if (i < 0) throw fail('this episode is not listed any more', 'ENOMETA');
            it = episode(m, k.type, l[i], lib, seen[i]);
        } else it = view(m, k.type, lib);
        it.inLib = !!(lib && inLib(lib)); it.cast = (m.cast || []).map((a) => text(a, 30)).slice(0, 4);
        if (!it.art) it.art = pic(m.background);
        it.genres = (m.genres || m.genre || []).map((g) => text(g, 24)).slice(0, 4);
        if (num(m.imdbRating)) it.rating = num(m.imdbRating);
        return it;
    }
    async function next(key) {
        const k = parse(key);
        if (k.k !== 'e') return null;
        const m = await title(k.type, k.id), l = ordered(m), i = l.findIndex((x) => x.id === k.x);
        const n = i < 0 ? null : l.slice(i + 1).filter((x) => out(x) && (x.s !== 0 || l[i].s === 0))[0];
        return n ? episode(m, k.type, n, null, false) : null;
    }

    /* ---------- streams: their addresses stay here ---------- */
    const streamsOf = new Map(), subsOf = new Map();       // key -> { at, list }
    const trim = (map) => { while (map.size > 12) map.delete(map.keys().next().value); };
    const streamId = (k) => (k.k === 'e' ? k.x : k.id);
    async function streams(key, want, group, speed) {
        const k = parse(key), w = Object.assign({}, WANT[want] || WANT.auto);
        // (automatic: what the car's connection gave lately, with room to spare)
        if (!WANT[want] || want === 'auto') { if (speed > 0) w.kbps = Math.max(1500, Math.min(w.kbps, Math.round(speed * 0.6))); if (w.kbps < 3000) w.h = 720; }
        let e = streamsOf.get(key);
        if (!e || now() - e.at > 10 * 60000) {
            const l = (await addons()).filter((a) => takes(a, 'stream', k.type, streamId(k)));
            if (!l.length) throw fail('none of your Stremio add-ons has streams for this', 'ENOSTREAM');
            const m = await meta(key).catch(() => ({})), secs = m.duration || (k.k === 'e' ? 2700 : 7200);
            e = { at: now(), list: [], skipped: 0, failed: [] };
            await Promise.all(l.map((a, ai) => ask(a, 'stream', k.type, streamId(k), null, 25000).then((j) => (j.streams || []).slice(0, 120).forEach((s, i) => {
                if (!s || !/^https?:\/\//.test(s.url || '')) { e.skipped++; return; }
                const b = s.behaviorHints || {}, r = readStream(s, secs);
                if (/\.m3u8(\?|$)/i.test(s.url)) { e.skipped++; return; }
                e.list.push(Object.assign(r, { id: crypto.createHash('sha1').update(String(s.url)).digest('hex').slice(0, 16), url: s.url, n: ai * 1000 + i, addon: text(a.m.name, 24), group: b.bingeGroup || null, file: b.filename ? String(b.filename) : null,
                    headers: (b.proxyHeaders && b.proxyHeaders.request) || null, text: text(b.filename || s.title || s.description || s.name, 110) }));
            }), (x) => { e.failed.push(text(a.m.name, 24) + ': ' + x.message); })));
            if (e.list.length) { streamsOf.set(key, e); trim(streamsOf); }
        }
        if (!e.list.length) throw fail(e.failed.length ? e.failed[0] : e.skipped ? 'only torrent streams for this: add a debrid service to your add-on' : 'no streams found for this', 'ENOSTREAM');
        const rank = (s) => score(s, w) + (group && s.group === group && s.cached ? 200 : 0);
        return { list: e.list.slice().sort((a, b) => (rank(b) - rank(a)) || (a.n - b.n)), skipped: e.skipped };
    }
    /** a stream as the app lists it */
    const streamView = (s) => ({ id: s.id, name: [s.res ? (s.res === 2160 ? '4K' : s.res + 'p') : null, s.codec === 'hevc' ? 'H.265' : s.codec === 'h264' ? 'H.264' : s.codec === 'av1' ? 'AV1 (does not play here)' : null, s.hdr ? 'HDR' : null, s.sound,
        s.size ? (s.size >= 1e9 ? (s.size / 1073741824).toFixed(1) + ' GB' : Math.round(s.size / 1048576) + ' MB') : null].filter(Boolean).join('  ') || s.addon, sub: s.addon + '   ' + s.text, cached: s.cached, res: s.res, hdr: s.hdr });
    const stream = (key, id) => { const e = streamsOf.get(key); return (e && e.list.filter((s) => s.id === id)[0]) || null; };

    /* ---------- subtitles from the add-ons ---------- */
    async function subtitles(key, s) {
        const k = parse(key), id = streamId(k), at = key + '|' + (s ? s.id : ''), had = subsOf.get(at);
        if (had) return had.map((x) => ({ id: x.id, lang: x.lang, name: x.name }));
        const l = (await addons()).filter((a) => takes(a, 'subtitles', k.type, id)), all = [], extra = s ? qs.stringify(Object.assign(s.file ? { filename: s.file } : {}, s.size ? { videoSize: s.size } : {})) : '';
        await Promise.all(l.map((a) => ask(a, 'subtitles', k.type, id, extra || null, 12000).then((j) => (j.subtitles || []).slice(0, 400).forEach((x) => { if (x && /^https?:\/\//.test(x.url || '')) all.push(x); }), () => {})));
        // the release that plays first: its name's words counted
        const words = (t) => String(t || '').toLowerCase().split(/[^a-z0-9]+/).filter((x) => x.length > 2), mine = words(s && (s.file || s.text));
        const fitness = (x) => { const w = words(x.movieReleaseName || x.subtitleFileName || x.id); return mine.filter((z) => w.indexOf(z) >= 0).length; };
        const n = {}, list = all.map((x, i) => ({ x, i, f: fitness(x) })).sort((a, b) => (b.f - a.f) || (a.i - b.i)).map((q) => {
            const lang = String(q.x.lang || 'und').toLowerCase(), name = langName(lang);
            n[name] = (n[name] || 0) + 1;
            return n[name] > (name === 'English' ? 6 : 2) ? null : { id: 'x' + q.i, lang, name: name + (n[name] > 1 ? ' ' + n[name] : ''), url: q.x.url };
        }).filter(Boolean).sort((a, b) => ((/^English/.test(b.name) ? 1 : 0) - (/^English/.test(a.name) ? 1 : 0)) || (a.name < b.name ? -1 : 1)).slice(0, 60);
        subsOf.set(at, list); trim(subsOf);
        return list.map((x) => ({ id: x.id, lang: x.lang, name: x.name }));
    }
    async function subtitleCues(key, s, id) {
        const x = (subsOf.get(key + '|' + (s ? s.id : '')) || []).filter((q) => q.id === id)[0];
        if (!x) throw fail('those subtitles are gone: choose again');
        const r = await nx.request({ url: x.url, headers: { 'User-Agent': UA }, timeoutMs: 15000, maxBytes: 3 * 1024 * 1024 });
        const c = r.status === 200 ? cues(r.body) : [];
        if (!c.length) throw fail('those subtitles cannot be read: try another');
        return c;
    }

    /* ---------- where a title is, written to the library as Stremio's apps do ---------- */
    const iso = () => new Date(now()).toISOString();
    async function entry(key) {
        const k = parse(key), got = await api('datastoreGet', { authKey: need().key, collection: 'libraryItem', ids: [k.id], all: false });
        const x = (got || []).filter((q) => q && q._id === k.id)[0];
        if (x) { x.state = x.state || {}; return x; }
        const m = await title(k.type, k.id);
        return { _id: k.id, name: m.name, type: k.type, poster: m.poster || null, posterShape: m.posterShape || 'poster', removed: true, temp: true, _ctime: iso(), _mtime: iso(), behaviorHints: m.behaviorHints || {},
            state: { lastWatched: null, timeWatched: 0, timeOffset: 0, overallTimeWatched: 0, timesWatched: 0, flaggedWatched: 0, duration: 0, video_id: null, watched: null, noNotif: false } };
    }
    /** sets one episode's mark; false when the marks there cannot be read (they are left alone) */
    async function mark(x, k, on) {
        const ids = ordered(await title(k.type, k.id)).map((v) => v.id), seen = marksRead(x.state.watched, ids), i = ids.indexOf(k.x);
        if (!seen || i < 0) return false;
        seen[i] = on;
        x.state.watched = marksWrite(seen, ids);
        return true;
    }
    /** one play's book-keeper: at(pos, duration) (s) now and then, done(pos, duration) at its end; writes go one after another, a failed one is only logged */
    function progress(key) {
        const k = parse(key), ep = k.k === 'e';
        let x = null, readAt = 0, chain = Promise.resolve(), last = null, lastAt = 0, seen = false;
        const write = (pos, dur, over) => {
            chain = chain.then(async () => {
                if (!acc || !(dur > 60) || !(pos >= 0)) return;
                // (read anew when it is a few minutes old: what the phone changed meanwhile stays)
                if (!x || now() - readAt > 150000) { x = await entry(key); readAt = now(); }
                const s = x.state, vid = ep ? k.x : k.id, ms = Math.round(pos * 1000), step = last === null ? 0 : Math.max(0, Math.min(ms - last, now() - lastAt + 1500));       // (a skip is no time watched)
                if (s.video_id !== vid) { s.video_id = vid; s.overallTimeWatched = (num(s.overallTimeWatched) || 0) + (num(s.timeWatched) || 0); s.timeWatched = 0; s.flaggedWatched = 0; }
                else s.timeWatched = (num(s.timeWatched) || 0) + step;
                last = ms; lastAt = now();
                s.duration = Math.round(dur * 1000); s.timeOffset = ms; s.lastWatched = iso();
                if (!seen && s.timeWatched > s.duration * WATCHED) { seen = true; if (!s.flaggedWatched) { s.flaggedWatched = 1; s.timesWatched = (num(s.timesWatched) || 0) + 1; if (ep) await mark(x, k, true); } }
                if (x.temp && !s.timesWatched) x.removed = true;
                if (x.removed) x.temp = true;
                if (over && pos > dur * CREDITS) {
                    const n = ep ? await next(key).catch(() => null) : null;
                    if (n) { s.video_id = parse(n.key).x; s.timeOffset = 1; s.overallTimeWatched = (num(s.overallTimeWatched) || 0) + (num(s.timeWatched) || 0); s.timeWatched = 0; s.flaggedWatched = 0; } else s.timeOffset = 0;
                    last = null;
                }
                x._mtime = iso();
                await put(x);
            }).catch((e) => log('saving the place: ' + e.message));
            return chain;
        };
        return { at: (p, d) => write(p, d, false), done: (p, d) => write(p, d, true) };
    }
    async function setWatched(key, on) {
        const k = parse(key), x = await entry(key), s = x.state;
        if (k.k === 'e') { if (!await mark(x, k, on)) throw fail('this show\'s marks cannot be read here: use Stremio on your phone'); if (on && s.video_id === k.x && s.timeOffset > 1) s.timeOffset = 1; }
        else { s.timesWatched = on ? (num(s.timesWatched) || 0) + 1 : 0; s.flaggedWatched = on ? 1 : 0; if (on) { s.timeOffset = 0; s.lastWatched = iso(); } }
        x._mtime = iso();
        await put(x);
    }
    /** in the library for good, or out of it (its place and marks stay, as in Stremio) */
    async function keepIn(key, on) {
        const x = await entry(key);
        x.removed = !on; x.temp = false; x._mtime = iso();
        await put(x);
    }
    /** out of "continue watching": its place is forgotten */
    async function forget(key) {
        const x = await entry(key);
        x.state.timeOffset = 0; if (x.temp) x.removed = true; x._mtime = iso();
        await put(x);
    }
    async function image(u) {
        if (!pic(u)) throw new Error('not a picture');
        const r = await nx.request({ url: u, headers: { 'User-Agent': UA, Accept: 'image/jpeg' }, timeoutMs: 15000, maxBytes: 4 * 1024 * 1024 });
        if (r.status !== 200 || !r.body.length) throw new Error('no picture there');
        return r.body;
    }
    return { linkCreate, linkRead, user, profileKey, use, sections, home, section, search, children, meta, next, streams, streamView, stream, subtitles, subtitleCues, progress, setWatched, keepIn, forget, image, addons, langName,
        refresh: () => { Object.keys(keep).forEach((k) => { if (!/^meta/.test(k)) delete keep[k]; }); streamsOf.clear(); } };
}

module.exports = { createStremio, isKey, parse, readStream, score, cues, marksRead, marksWrite, WANT };
