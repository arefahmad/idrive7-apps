'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * relay.js - the film's file for the player, at an address of this process's own on 127.0.0.1: the player (tvh-player, as nobody) has no internet and
 * no TLS, and never learns the real address, which can hold the owner's debrid key. It asks for ranges as its demuxer needs them; each is asked
 * of the real server here. A connection that breaks (the road) is taken up again at the byte it stopped at, for GIVE_UP_MS without a byte.
 *
 *   const relay = createRelay({ nx, log });
 *   relay.open({ url, headers }) -> Promise<{ url }>      one film at a time: the last one's address stops working
 *   relay.state() -> { bytes, waiting, error }            relay.close()
 *
 * Plain Node 8.
 */
const http = require('http');
const urlm = require('url');
const crypto = require('crypto');

const GIVE_UP_MS = 90000, SILENT_MS = 15000;
const UA = 'Mozilla/5.0 (X11; Linux x86_64) StremioCar/1';

function createRelay(o) {
    const nx = o.nx, log = o.log || (() => {}), giveUp = o.giveUpMs || GIVE_UP_MS, silent = o.silentMs || SILENT_MS;
    let server = null, port = 0, cur = null;

    /** the real server's answer from byte `from` (to `to`), its redirects followed; the address they end at is kept for the next ranges */
    async function upstream(f, from, to) {
        let u = f.final || f.url;
        for (let hop = 0; hop < 6; hop++) {
            const r = await nx.stream({ url: u, headers: Object.assign({ 'User-Agent': UA, Accept: '*/*' }, f.headers || {}, { Range: 'bytes=' + from + '-' + (to === null ? '' : to) }), timeoutMs: 25000 }, 3);   // (3: netx follows none itself)
            if (r.status >= 300 && r.status < 400 && r.headers.location) { r.res.resume(); r.abort(); u = urlm.resolve(u, r.headers.location); continue; }
            if (r.status === 206 || (r.status === 200 && from === 0)) { f.final = u; return r; }
            r.abort();
            if (f.final) { f.final = null; u = f.url; continue; }       // (a direct address that ran out: the add-on's own again, once)
            throw Object.assign(new Error(r.status === 200 ? 'this source cannot be skipped through' : 'the source answered HTTP ' + r.status), { status: r.status, last: r.status >= 400 && r.status < 500 && r.status !== 429 });
        }
        throw Object.assign(new Error('the source sends from one address to the next'), { last: true });
    }
    const total = (r) => { const m = /\/(\d+)\s*$/.exec(r.headers['content-range'] || ''); return m ? Number(m[1]) : r.status === 200 && r.headers['content-length'] ? Number(r.headers['content-length']) : null; };

    function serve(req, res) {
        const f = cur;
        if (!f || req.url !== '/' + f.token) { res.writeHead(404); res.end(); return; }
        const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || ''), from = m ? Number(m[1]) : 0, to = m && m[2] !== '' ? Number(m[2]) : null;
        let at = from, gone = false, up = null, began = false, moved = Date.now(), tries = 0, timer = null, end = to;
        const over = () => { gone = true; clearInterval(timer); if (up) up.abort(); };
        req.on('close', over); res.on('close', over); res.on('error', over);
        const lost = (e) => {
            if (gone) return;
            if (f !== cur) { over(); res.destroy(); return; }
            const why = String((e && e.message) || 'the connection broke').replace(/https?:\/\/\S+/g, '(address)');
            if ((e && e.last && !began) || Date.now() - moved > giveUp) {
                f.error = why; f.waiting = false;
                log('film: given up at ' + Math.round(at / 1048576) + ' MB: ' + why);
                over();
                if (!began) { res.writeHead(502); res.end(); } else res.destroy();
                return;
            }
            f.waiting = true;
            if (tries === 1) log('film: ' + why + ' at ' + Math.round(at / 1048576) + ' MB, trying again');
            setTimeout(go, Math.min(8000, 400 * Math.pow(2, Math.min(5, tries++))));
        };
        function go() {
            if (gone) return;
            if (f !== cur) { over(); res.destroy(); return; }
            upstream(f, at, to).then((r) => {
                if (gone || f !== cur) { r.abort(); return; }
                up = r;
                const t = total(r);
                if (!began) {
                    began = true;
                    if (end === null && t !== null) end = t - 1;
                    const h = { 'Content-Type': 'application/octet-stream', 'Accept-Ranges': 'bytes', Connection: 'close' };
                    if (end !== null) h['Content-Length'] = end - from + 1;
                    if (m && t !== null) h['Content-Range'] = 'bytes ' + from + '-' + end + '/' + t;
                    res.writeHead(m && t !== null ? 206 : 200, h);
                }
                let heard = Date.now(), ended = false, held = false;
                clearInterval(timer);
                const stop = (e) => { if (ended) return; ended = true; clearInterval(timer); r.abort(); if (gone) return; if (end !== null && at > end) { res.end(); return; } if (end === null && !e) { res.end(); return; } lost(e); };
                timer = setInterval(() => { if (!held && Date.now() - heard > silent) stop(new Error('no data for ' + Math.round(silent / 1000) + ' s')); }, Math.min(1000, silent / 3));
                r.res.on('data', (d) => {
                    if (ended || gone) return;
                    heard = moved = Date.now(); tries = 0; f.waiting = false; f.error = null;
                    if (end !== null && at + d.length > end + 1) d = d.slice(0, end + 1 - at);
                    at += d.length; f.bytes += d.length;
                    if (!res.write(d)) { held = true; r.res.pause(); res.once('drain', () => { held = false; heard = Date.now(); r.res.resume(); }); }
                });
                r.res.on('end', () => stop(null)); r.res.on('aborted', () => stop(new Error('the connection broke'))); r.res.on('error', stop);
            }, lost);
        }
        go();
    }
    function listen() {
        if (server) return Promise.resolve();
        return new Promise((ok, no) => { server = http.createServer(serve); server.on('error', no); server.listen(0, '127.0.0.1', () => { port = server.address().port; ok(); }); });
    }
    return {
        open: (f) => listen().then(() => { cur = { url: f.url, headers: f.headers || null, token: crypto.randomBytes(16).toString('hex'), final: null, bytes: 0, waiting: false, error: null }; return { url: 'http://127.0.0.1:' + port + '/' + cur.token }; }),
        state: () => (cur ? { bytes: cur.bytes, waiting: cur.waiting, error: cur.error } : null),
        drop: () => { cur = null; },
        close: () => { cur = null; if (server) server.close(); server = null; },
    };
}
module.exports = { createRelay };
