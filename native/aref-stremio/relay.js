'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * relay.js - the film's file for the player, at an address of this process's own on 127.0.0.1: the player (tvh-player, as nobody) has no internet and
 * no TLS, and never learns the real address, which can hold the owner's debrid key.
 *
 * The file is fetched in pieces of PIECE bytes, LANES at once (one connection alone is slow on a phone's network: each waits for its own losses), up to
 * AHEAD pieces past where the player reads, and kept in memory; what lies behind goes, but the file's first and last piece stay (its index: a skip then
 * starts at once). A connection that breaks or falls silent is taken up again at the byte it stopped at, for GIVE_UP_MS without a byte anywhere.
 * A server that gives no parts of a file is read in one go.
 *
 *   const relay = createRelay({ nx, log });
 *   relay.open({ url, headers }) -> Promise<{ url }>      one film at a time; the same url again keeps what is in memory
 *   relay.state() -> { bytes, waiting, error, kbps, held }    kbps: what the connection gave while it was asked (0: not known yet)
 *   relay.drop()  relay.close()
 *
 * Plain Node 8.
 */
const http = require('http');
const urlm = require('url');
const crypto = require('crypto');

const GIVE_UP_MS = 90000, SILENT_MS = 9000;
const PIECE = 4 * 1024 * 1024, LANES = 4, AHEAD = 16;       // 64 MiB past the player's place, beside what the player itself holds
const UA = 'Mozilla/5.0 (X11; Linux x86_64) StremioCar/1';

function createRelay(o) {
    const nx = o.nx, log = o.log || (() => {}), giveUp = o.giveUpMs || GIVE_UP_MS, silent = o.silentMs || SILENT_MS, PZ = o.piece || PIECE, lanesMax = o.lanes || LANES, ahead = o.ahead || AHEAD;
    let server = null, port = 0, cur = null;
    // (no address and no server's name: it can be the owner's own)
    const safe = (e) => String((e && e.message) || 'the connection broke').replace(/https?:\/\/\S+/g, '(address)').replace(/\b(?:[a-z0-9_-]+\.)+[a-z]{2,}\b/gi, '(server)');

    /** the real server's answer from byte `from` (to `to`), its redirects followed; the address they end at is kept for the next pieces */
    async function upstream(f, from, to) {
        let u = f.final || f.url;
        for (let hop = 0; hop < 7; hop++) {
            const r = await nx.stream({ url: u, headers: Object.assign({ 'User-Agent': UA, Accept: '*/*' }, f.headers || {}, { Range: 'bytes=' + from + '-' + (to === null ? '' : to) }), timeoutMs: 20000 }, 3);   // (3: netx follows none itself)
            if (r.status >= 300 && r.status < 400 && r.headers.location) { r.res.resume(); r.abort(); u = urlm.resolve(u, r.headers.location); continue; }
            if (r.status === 206 || (r.status === 200 && from === 0)) { f.final = u; return r; }
            r.res.resume(); r.abort();
            if (f.final && r.status >= 400 && r.status < 500 && r.status !== 429) { f.final = null; u = f.url; continue; }       // (a direct address that ran out: the add-on's own again)
            throw Object.assign(new Error(r.status === 200 ? 'this source cannot be skipped through' : 'the source answered HTTP ' + r.status), { status: r.status, last: r.status >= 400 && r.status < 500 && r.status !== 429 && r.status !== 408 });
        }
        throw Object.assign(new Error('the source sends from one address to the next'), { last: true });
    }
    const sizeOf = (r) => { const m = /\/(\d+)\s*$/.exec(r.headers['content-range'] || ''); return m ? Number(m[1]) : null; };

    /* ---------- the pieces ---------- */
    const lastOf = (f) => Math.floor((f.size - 1) / PZ);
    const end = (f, i) => Math.min(f.size, (i + 1) * PZ) - 1;
    const wanted = (f, i) => i === 0 || i === lastOf(f) || i === f.extra || (f.at !== null && i >= f.at - 1 && i <= f.at + ahead);
    function forget(f) {
        Object.keys(f.pieces).forEach((k) => { const i = Number(k); if (!wanted(f, i)) { const p = f.pieces[k]; delete f.pieces[k]; p.gone = true; if (p.r) { p.r.abort(); } } });
    }
    const tell = (f) => { const w = f.waiters; f.waiters = []; w.forEach((fn) => fn()); };
    /** the speed while something is on its way: bytes over the seconds at least one lane was busy (the last ~20 s of them) */
    function count(f, n) {
        const t = Date.now(), m = f.meter;
        if (f.busy < 2) return;
        if (m.at) { const dt = Math.min(2000, t - m.at); m.ms += dt; }
        m.at = t; m.bytes += n;
        if (m.ms > 20000) { m.ms /= 2; m.bytes /= 2; }
        if (m.ms > 2500) f.kbps = Math.round(m.bytes * 8 / m.ms);
    }
    function run(f) {
        if (f !== cur || f.dead || f.size === null) return;
        let busy = 0;
        Object.keys(f.pieces).forEach((k) => { if (f.pieces[k].busy) busy++; });
        if (!busy && !Object.keys(f.pieces).some((k) => !f.pieces[k].done && f.pieces[k].tries > 0)) f.moved = Date.now();       // (nothing was on its way, a full memory or a pause: that was no silence)
        const list = f.extra !== null ? [f.extra] : [];
        if (f.at !== null) for (let i = f.at; i <= Math.min(lastOf(f), f.at + ahead); i++) list.push(i);
        for (let n = 0; n < list.length && busy < f.lanes; n++) {
            const i = list[n];
            let p = f.pieces[i];
            if (!p) p = f.pieces[i] = { i, parts: [], got: 0, done: false, busy: false, r: null, tries: 0, gone: false };
            if (!p.done && !p.busy) { busy++; fetch(f, p); }
        }
        f.busy = busy;
        if (busy < 2) f.meter.at = 0;       // (the speed is what several lanes give together: with one, or none, its clock stands)
    }
    function fetch(f, p) {
        p.busy = true;
        const from = p.i * PZ + p.got, to = end(f, p.i);
        if (from > to) { p.busy = false; p.done = true; run(f); return; }
        let over = false, timer = null, heard = Date.now();
        const stop = (e) => {
            if (over) return;
            over = true; clearInterval(timer); p.busy = false;
            if (p.r) { p.r.abort(); p.r = null; }
            if (p.gone || f !== cur || f.dead) return;
            if (p.i * PZ + p.got > to) { p.done = true; p.tries = 0; run(f); return; }
            if (e && (e.status === 429 || e.status === 503) && f.lanes > 1) { f.lanes--; log('film: the source wants fewer connections: ' + f.lanes); }
            if ((e && e.last) || Date.now() - f.moved > giveUp) { if (f.error === null || !f.dead) { f.dead = true; f.error = safe(e); f.waiting = false; log('film: given up at ' + Math.round(from / 1048576) + ' MB: ' + f.error); tell(f); } return; }
            if (p.tries === 1) log('film: ' + safe(e) + ', piece ' + p.i + ', trying again');
            f.waiting = Date.now() - f.moved > 1500;
            p.busy = true;                  // (its turn is kept while it waits)
            setTimeout(() => { p.busy = false; if (!p.gone && f === cur && !f.dead) run(f); }, Math.min(6000, 250 * Math.pow(2, Math.min(5, p.tries++))));
        };
        timer = setInterval(() => { if (Date.now() - heard > silent) stop(new Error('no data for ' + Math.round(silent / 1000) + ' s')); }, Math.min(1000, silent / 3));
        upstream(f, from, to).then((r) => {
            if (over || p.gone || f !== cur) { r.abort(); if (!over) stop(null); return; }
            p.r = r; heard = Date.now();
            r.res.on('data', (d) => {
                if (over || p.gone) return;
                heard = f.moved = Date.now(); f.waiting = false; p.tries = 0;
                const room = to - (p.i * PZ + p.got) + 1;
                if (d.length > room) d = d.slice(0, room);
                p.parts.push(d); p.got += d.length; f.bytes += d.length; count(f, d.length);
                tell(f);
                if (p.i * PZ + p.got > to) stop(null);
            });
            r.res.on('end', () => stop(new Error('the connection broke'))); r.res.on('aborted', () => stop(new Error('the connection broke'))); r.res.on('error', stop);
        }, stop);
    }
    /** the bytes there are from `at` on (one chunk), or null while they are on their way */
    function take(f, at) {
        const p = f.pieces[Math.floor(at / PZ)];
        if (!p) return null;
        let off = at - p.i * PZ;
        if (off >= p.got) return null;
        if (p.done && p.parts.length > 1) p.parts = [Buffer.concat(p.parts)];       // (whole: one block, found at once)
        for (let k = 0; k < p.parts.length; k++) { if (off < p.parts[k].length) return p.parts[k].slice(off, off + 262144); off -= p.parts[k].length; }
        return null;
    }

    /* ---------- the player's requests ---------- */
    function serve(req, res) {
        const f = cur;
        if (!f || req.url !== '/' + f.token) { res.writeHead(404); res.end(); return; }
        const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), from = m ? Number(m[1]) : 0, to0 = m && m[2] !== '' ? Number(m[2]) : null;
        let gone = false;
        const over = () => { gone = true; };
        req.on('close', over); res.on('close', over); res.on('error', over);
        head(f).then(() => {
            if (gone || f !== cur) { res.destroy(); return; }
            if (f.whole) { plain(f, res, () => gone); return; }
            if (from >= f.size) { res.writeHead(416, { 'Content-Range': 'bytes */' + f.size }); res.end(); return; }
            const to = Math.min(f.size - 1, to0 === null ? f.size - 1 : to0);
            res.writeHead(206, { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', Connection: 'close', 'Content-Length': to - from + 1, 'Content-Range': 'bytes ' + from + '-' + to + '/' + f.size });
            let at = from;
            // the newest request is where the player reads; one that begins at the file's very end only looks up its index: what was fetched for the film stays
            const i0 = Math.floor(from / PZ), index = i0 > 1 && i0 >= lastOf(f) - 1, mine = {};
            if (index) f.extra = i0; else { f.reader = mine; f.extra = null; }
            const go = () => {
                while (!gone) {
                    if (f !== cur || f.dead) { res.destroy(); return; }
                    if (at > to) { res.end(); return; }
                    if (f.reader === mine) { const i = Math.floor(at / PZ); if (i !== f.at) { f.at = i; forget(f); } run(f); }
                    else if (index && Math.floor(at / PZ) >= i0) { f.extra = Math.floor(at / PZ); run(f); }
                    else if (!f.pieces[Math.floor(at / PZ)]) { res.destroy(); return; }          // (an older request whose piece went)
                    let d = take(f, at);
                    if (!d) { f.waiters.push(go); return; }
                    if (d.length > to - at + 1) d = d.slice(0, to - at + 1);
                    at += d.length;
                    if (!res.write(d)) { res.once('drain', go); return; }
                }
            };
            go();
        }, () => { if (!gone) { res.writeHead(502); res.end(); } });
    }
    /** the first answer: how long the file is; what it brings is the first piece's beginning */
    function head(f) {
        if (f.head) return f.head;
        const t0 = Date.now();
        const ask = (n) => upstream(f, 0, PZ - 1).then((r) => {
            if (f !== cur) { r.abort(); throw new Error('another film'); }
            f.moved = Date.now();
            const size = r.status === 206 ? sizeOf(r) : null;
            if (size === null) { f.whole = r; f.size = null; return; }
            f.size = size;
            const p = f.pieces[0] = { i: 0, parts: [], got: 0, done: false, busy: true, r, tries: 0, gone: false }, to = end(f, 0);
            let done = false;
            const stop = () => { if (done) return; done = true; r.abort(); p.r = null; p.busy = false; if (p.got > to) p.done = true; run(f); };
            let heard = Date.now();
            const t = setInterval(() => { if (done) clearInterval(t); else if (Date.now() - heard > silent) stop(); }, 1000);
            r.res.on('data', (d) => { if (done) return; heard = f.moved = Date.now(); if (d.length > to + 1 - p.got) d = d.slice(0, to + 1 - p.got); p.parts.push(d); p.got += d.length; f.bytes += d.length; count(f, d.length); tell(f); if (p.got > to) stop(); });
            r.res.on('end', stop); r.res.on('aborted', stop); r.res.on('error', stop);
        }, (e) => {
            if (f !== cur) throw e;
            if ((e && e.last) || Date.now() - t0 > giveUp) { f.error = safe(e); f.dead = true; log('film: ' + f.error); throw e; }
            f.waiting = true;
            return new Promise((ok) => setTimeout(ok, Math.min(6000, 300 * Math.pow(2, Math.min(5, n))))).then(() => ask(n + 1));
        });
        f.head = ask(0);
        f.head.catch(() => {});
        return f.head;
    }
    /** a source without parts: its one answer handed on as it comes (no skipping) */
    function plain(f, res, gone) {
        const r = f.whole;
        if (f.used) { res.writeHead(502); res.end(); return; }
        f.used = true;
        const h = { 'Content-Type': 'application/octet-stream', Connection: 'close' };
        if (r.headers['content-length']) h['Content-Length'] = r.headers['content-length'];
        res.writeHead(200, h);
        r.res.on('data', (d) => { if (gone() || f !== cur) { r.abort(); return; } f.bytes += d.length; f.moved = Date.now(); if (!res.write(d)) { r.res.pause(); res.once('drain', () => r.res.resume()); } });
        r.res.on('end', () => res.end()); r.res.on('aborted', () => res.destroy()); r.res.on('error', () => res.destroy()); res.on('close', () => r.abort());
    }
    function put(f) { if (!f) return; f.gone = true; Object.keys(f.pieces).forEach((k) => { const p = f.pieces[k]; p.gone = true; if (p.r) p.r.abort(); }); f.pieces = {}; if (f.whole) f.whole.abort(); tell(f); }
    function listen() {
        if (server) return Promise.resolve();
        return new Promise((ok, no) => { server = http.createServer(serve); server.on('error', no); server.listen(0, '127.0.0.1', () => { port = server.address().port; ok(); }); });
    }
    return {
        open: (f) => listen().then(() => {
            if (cur && cur.url === f.url && !cur.dead && !cur.whole) { cur.token = crypto.randomBytes(16).toString('hex'); cur.error = null; cur.moved = Date.now(); }
            else {
                const old = cur;
                cur = { url: f.url, headers: f.headers || null, token: crypto.randomBytes(16).toString('hex'), final: null, size: null, whole: null, used: false, head: null, pieces: {}, at: null, extra: null, busy: 0, reader: null, waiters: [], lanes: lanesMax, bytes: 0, waiting: false, error: null, dead: false,
                    moved: Date.now(), meter: { at: 0, ms: 0, bytes: 0 }, kbps: old ? old.kbps : 0 };
                put(old);
            }
            return { url: 'http://127.0.0.1:' + port + '/' + cur.token };
        }),
        state: () => (cur ? { bytes: cur.bytes, waiting: cur.waiting, error: cur.error, kbps: cur.kbps, held: Object.keys(cur.pieces).reduce((a, k) => a + cur.pieces[k].got, 0) } : null),
        drop: () => { const f = cur; cur = null; put(f); },
        close: () => { const f = cur; cur = null; put(f); if (server) server.close(); server = null; },
    };
}
module.exports = { createRelay };
