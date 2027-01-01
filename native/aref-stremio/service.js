'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * service.js - films and shows from your Stremio account on the head unit, for the app "Stremio" (apps/aref_stremio). Root, the unit's /usr/bin/node.
 * (Made from Drivefin's service.js, clucraft/jellyfin-idrive, built as amn-iptv's is, M850i-amn/idrive7-apps, from aurelmarius' TVH Player; GPL-3.0-or-later.)
 *
 * Started by the app's first connection to /run/aref-stremio.sock (socket activation), never at boot; ends 10 minutes after the app's last request
 * while nothing plays.
 *   client.js     the Stremio client, a child running as the tool's internet uid (mgu-uplink routes it, never root)
 *   tvh-player    the film (player.js): started here as root for its frame file, it runs as nobody with the groups video and mgu_alsa
 *   state         /var/opt/aref-stremio/state: account.json (this car's sign-in; 0600, root's), prefs.json, art/ (posters, 48 MiB at most)
 * The app never gets the sign-in, an add-on's address or a stream's address; nothing logs them. Sign out deletes the sign-in here.
 *
 * Control: one JSON object per line, the reply one line:
 *   status refresh exit | link-start link-cancel | profile {id, pin} profile-choose | signout
 *   home | section {key, sort, unwatched, start, size} | children {key, of} | meta {key} | streams {key, quality} | search {q} | art {path, w, h} | watched {key, on}
 *   play {key, offset, quality, stream} pause resume seek {pos} stop audio {i} subtitle {id} cues {gen, from} prefs {gain, even, subs}
 *
 * While a film plays the app asks every second; 90 s without a request (the app was closed, or crashed) and the film stops.
 *
 * Plain Node 8.
 */
const fs = require('fs');
const net = require('net');
const path = require('path');
const crypto = require('crypto');
const { fork } = require('child_process');
const { createPlayer } = require('./player');

const VERSION = '0.3.0';
const IDLE_MS = 10 * 60 * 1000;
const WATCH_MS = 90 * 1000;
const PAUSE_MS = 12 * 1000;
const NET_UID = 13288;    // component.json "uids": the only uid of this tool mgu-uplink routes
const LOG_LINES = 60;
const PLAYING = ['loading', 'playing', 'buffering'];
const ART_BYTES = 48 * 1024 * 1024;
const ART_NONE_MS = 10 * 60 * 1000;
const QUALITY = ['auto', 'best', '1080', '720', 'low'];
const { isKey } = require('./stremio');

function createService(opts) {
    const o = Object.assign({
        stateDir: process.env.STR_STATE || '/var/opt/aref-stremio/state',
        uid: process.env.STR_UID === '' ? null : Number(process.env.STR_UID || NET_UID),
        leasePath: process.env.STR_LEASE || '/run/mgu-uplink/lease.json',
        now: Date.now,
        childEnv: {},
        playerBin: process.env.STR_PLAYER || path.join(__dirname, 'tvh-player'),
        playerEnv: {},
        playerArgs: undefined, playerCwd: undefined,
        videoPath: undefined,
        watchMs: WATCH_MS,
        pauseMs: PAUSE_MS,
            }, opts || {});
    const now = o.now;
    const lines = [];
    function log(s) {
        const t = new Date(now()).toISOString().slice(11, 19);
        lines.push(t + ' ' + s);
        if (lines.length > LOG_LINES) lines.shift();
        console.log(s);
    }

    /* ---------- state ---------- */
    const mkdir = (d) => { try { fs.mkdirSync(d, 0o700); } catch (e) { /* there */ } try { fs.chmodSync(d, 0o700); } catch (e) { /* not ours to change */ } };
    mkdir(o.stateDir);
    const file = (n) => path.join(o.stateDir, n);
    const readJson = (n) => { try { return JSON.parse(fs.readFileSync(file(n), 'utf8')); } catch (e) { return null; } };
    function writeJson(n, v) {
        const tmp = file(n + '.tmp');
        fs.writeFileSync(tmp, JSON.stringify(v, null, 1), { mode: 0o600 });
        fs.chmodSync(tmp, 0o600);
        fs.renameSync(tmp, file(n));
    }
    // { master: the account's key, key: the chosen profile's (or the same), user, profiles: [{ id, name, locked, face }], profile: the chosen one's id }
    let account = readJson('account.json');
    if (account && !account.master) account = null;
    let prefs = readJson('prefs.json') || null;
    const ready = () => !!(account && account.key);            // (signed in, and a profile chosen where there are several)
    const saveAccount = () => { try { writeJson('account.json', account); } catch (e) { log('account: ' + e.message); } };

    const st = { version: VERSION, client: { state: ready() ? 'starting' : 'signed-out' }, error: null, playback: null };
    const sign = { asking: false, code: null, link: null, busy: false, error: null };
    const signReset = () => Object.assign(sign, { asking: false, code: null, link: null, busy: false, error: null });

    /* ---------- questions for the client (the internet) ---------- */
    const asks = {};
    function ask(what, extra, timeoutMs) {
        startChild();
        if (!child || !(what === 'art' ? account : ready())) return Promise.reject(new Error(account ? 'the Stremio client did not start' : 'not signed in'));
        return new Promise((res, rej) => {
            const id = crypto.randomBytes(6).toString('hex');
            const t = setTimeout(() => { if (asks[id]) { delete asks[id]; rej(new Error('the server did not answer in time')); } }, timeoutMs || 30000);
            asks[id] = (m) => { clearTimeout(t); if (m.ok) res(m.value); else rej(new Error(m.error)); };
            toChild(Object.assign({ op: 'ask', id, what }, extra || {}));
        });
    }

    /* ---------- posters (state/art/<hash>.rgba: 8 bytes w, h then RGBA; made by the client, kept by their address) ---------- */
    const artDir = file('art');
    const artNone = {}, artBusy = {};
    const artStats = { made: 0, kept: 0, failed: 0, last: null };
    function artPrune() {
        let list;
        try { list = fs.readdirSync(artDir).map((n) => { const s = fs.statSync(path.join(artDir, n)); return { n, size: s.size, at: s.mtimeMs || +s.mtime }; }); } catch (e) { return; }
        let total = list.reduce((a, f) => a + f.size, 0);
        if (total <= ART_BYTES) return;
        list.sort((a, b) => a.at - b.at);
        for (let i = 0; i < list.length && total > ART_BYTES * 0.8; i++) { try { fs.unlinkSync(path.join(artDir, list[i].n)); total -= list[i].size; } catch (e) { /* gone */ } }
    }
    function art(p, w, h) {
        p = String(p || ''); w = Math.round(Number(w)); h = Math.round(Number(h));
        if (!/^https?:\/\//.test(p) || p.length > 700 || !(w >= 16 && w <= 1024 && h >= 16 && h <= 1024)) return Promise.resolve({ none: true, why: 'not a picture' });
        const key = crypto.createHash('sha1').update(p + '|' + w + 'x' + h).digest('hex');
        const f = path.join(artDir, key + '.rgba');
        try {
            const b = fs.readFileSync(f);
            if (b.length === 8 + b.readUInt32LE(0) * b.readUInt32LE(4) * 4) { artStats.kept++; return Promise.resolve({ w: b.readUInt32LE(0), h: b.readUInt32LE(4), img: b.slice(8).toString('base64') }); }
        } catch (e) { /* not kept */ }
        if (artNone[key] && artNone[key].until > now()) return Promise.resolve({ none: true, why: artNone[key].why });
        if (artBusy[key]) return artBusy[key];
        const done = (v) => { delete artBusy[key]; return v; };
        artBusy[key] = ask('art', { path: p, w, h }, 30000).then((v) => {
            if (!v || v.w !== w || v.h !== h || typeof v.img !== 'string') throw new Error('a picture of another size');
            artStats.made++;
            try {
                mkdir(artDir);
                const head = Buffer.alloc(8); head.writeUInt32LE(w, 0); head.writeUInt32LE(h, 4);
                fs.writeFileSync(f, Buffer.concat([head, Buffer.from(v.img, 'base64')]), { mode: 0o600 });
                if (artStats.made % 40 === 0) artPrune();
            } catch (e) { log('art: ' + e.message); }
            return done({ w, h, img: v.img });
        }, (e) => {
            artStats.failed++;
            if (artStats.last !== e.message) log('art: ' + e.message);
            artStats.last = e.message;
            artNone[key] = { until: now() + ART_NONE_MS, why: e.message };
            return done({ none: true, why: e.message });
        });
        return artBusy[key];
    }
    const artForget = () => { try { fs.readdirSync(artDir).forEach((n) => fs.unlinkSync(path.join(artDir, n))); } catch (e) { /* none */ } };

    /* ---------- the player (root: its frame file; it runs as nobody) ---------- */
    const player = createPlayer({ bin: o.playerBin, args: o.playerArgs, cwd: o.playerCwd, uid: o.uid, env: o.playerEnv, videoPath: o.videoPath, log,
        onEvent: (id, ev) => toChild({ op: 'player', id, ev }) });

    /* ---------- the client (internet uid) ---------- */
    let child = null, childStarts = 0;
    const runMsg = () => ({ op: 'run', account: { key: account.key, master: account.master }, speed: (readJson('speed.json') || {}).kbps || 0 });
    function startChild() {
        if (child) return;
        childStarts++;
        const env = Object.assign({ PATH: process.env.PATH || '/usr/bin:/bin', STR_LEASE: o.leasePath }, o.childEnv);
        // fd 4: the film's stream, from the client to the player (player.js)
        const fopts = { env, stdio: ['ignore', 'inherit', 'inherit', 'ipc', 'pipe'] };
        if (o.uid !== null) { fopts.uid = o.uid; fopts.gid = o.uid; }
        let c;
        try { c = fork(path.join(__dirname, 'client.js'), [], fopts); }
        catch (e) { st.error = 'the Stremio client did not start: ' + e.message; log(st.error); return; }
        child = c;
        if (c.stdio[4]) player.attach(c.stdio[4]);
        if (prefs) setTimeout(() => toChild({ op: 'prefs', prefs }), 0);
        c.on('message', onChild);
        c.on('error', (e) => log('client: ' + e.message));
        c.on('exit', (code, sig) => {
            if (child !== c) return;
            child = null;
            Object.keys(asks).forEach((id) => { asks[id]({ ok: false, error: 'the Stremio client ended' }); delete asks[id]; });
            player.stopAll();
            st.playback = null; signReset();
            if (stopping) return;
            log('client ended (' + (sig || code) + ')' + (childStarts < 20 ? ', starting it again in 5 s' : ''));
            st.client = { state: ready() ? 'error' : 'signed-out', error: ready() ? 'the Stremio client ended' : null };
            if (childStarts < 20) setTimeout(() => { startChild(); if (ready()) toChild(runMsg()); }, 5000);
        });
    }
    const toChild = (m) => { if (child && child.connected) { try { child.send(m); } catch (e) { /* ending */ } } };
    function onChild(m) {
        if (!m) return;
        if (m.ev === 'log') log(m.line);
        else if (m.ev === 'status') st.client = m.status;
        else if (m.ev === 'ready') log('client running as uid ' + m.uid);
        else if (m.ev === 'playback') st.playback = m.status;
        else if (m.ev === 'speed') { try { writeJson('speed.json', { kbps: Number(m.kbps) || 0, at: now() }); } catch (e) { /* next time */ } }
        else if (m.ev === 'answer' && asks[m.id]) { asks[m.id](m); delete asks[m.id]; }
        else if (m.ev === 'player-start') player.start(m.id, m.env);
        else if (m.ev === 'player-ctl') player.ctl(m.id, m.line);
        else if (m.ev === 'player-stop') player.stop(m.id);
        else if (m.ev === 'link') {
            sign.asking = false;
            sign.code = (m.link && m.link.code) || null; sign.link = (m.link && m.link.link) || null;
            if (m.link && m.link.error) sign.error = String(m.link.error);
        } else if (m.ev === 'linked' && typeof m.key === 'string' && m.key) {
            const l = (m.profiles || []).slice(0, 12);
            account = { master: m.key, key: l.length > 1 ? null : m.key, user: m.user || null, face: m.face || null, profiles: l, profile: null, at: now() };
            saveAccount(); signReset();
            if (ready()) toChild(runMsg());
        } else if (m.ev === 'faces') {
            // (only what shows: their names and pictures; which profiles there are, and the keys, stay as signed in)
            if (!account) return;
            const was = JSON.stringify(account);
            if (m.face) account.face = m.face;
            (m.profiles || []).forEach((p) => (account.profiles || []).forEach((q) => { if (q.id === p.id) { q.name = p.name; q.face = p.face; } }));
            if (JSON.stringify(account) !== was) saveAccount();
        } else if (m.ev === 'profile') {
            sign.busy = false;
            if (!account) return;
            if (!m.ok) { sign.error = String(m.error || 'that profile did not open'); return; }
            account.key = m.key; account.profile = String(m.id); sign.error = null;
            saveAccount(); toChild(runMsg());
        }
    }

    /* ---------- control ---------- */
    let lastReq = now(), idleTimer = null, stopping = false;
    function bump() { lastReq = now(); }
    function uplink() {
        try { const l = JSON.parse(fs.readFileSync(o.leasePath, 'utf8')); return l && l.ip ? { online: true, iface: l.interface || null } : { online: false }; }
        catch (e) { return { online: false }; }
    }
    const playing = () => !!(st.playback && PLAYING.indexOf(st.playback.state) >= 0);
    const signing = () => !!(sign.code || sign.asking || sign.busy);
    const mine = () => (account.profiles || []).filter((p) => p.id === account.profile)[0] || {};
    function status() {
        const ps = player.state();
        return {
            version: VERSION, now: now(), uplink: uplink(), error: st.error,
            account: ready() ? { user: mine().name || account.user || null, face: mine().face || account.face || null, several: (account.profiles || []).length > 1 } : null,
            client: st.client,
            signin: { asking: sign.asking, code: sign.code, link: sign.link, busy: sign.busy, error: sign.error, profiles: account && !account.key ? account.profiles : null },
            playback: st.playback, prefs,
            player: { running: ps.running, error: ps.error, decoder: ps.decoder, audio: ps.audio, videoPath: ps.videoPath, exits: ps.exits },
            art: artStats, log: lines.slice(-16),
        };
    }
    const wrap = (p, shape) => p.then((v) => v, (e) => Object.assign({ error: e.message }, shape || {}));
    async function command(m) {
        bump();
        const cmd = m && m.cmd;
        if (cmd === 'link-start') {
            if (!ready() || (st.client && st.client.state === 'refused')) {
                startChild();
                Object.assign(sign, { asking: true, code: null, link: null, busy: false, error: null });
                toChild({ op: 'link-start' });
            }
        } else if (cmd === 'link-cancel') {
            Object.assign(sign, { asking: false, code: null, link: null });
            toChild({ op: 'link-cancel' });
        } else if (cmd === 'profile') {
            if (account && !account.key && (account.profiles || []).some((p) => p.id === String(m.id))) {
                startChild(); Object.assign(sign, { busy: true, error: null });
                toChild({ op: 'profile', master: account.master, id: String(m.id), pin: m.pin ? String(m.pin).slice(0, 12) : null });
            }
        } else if (cmd === 'profile-choose') {
            if (ready() && (account.profiles || []).length > 1) {
                toChild({ op: 'signout' }); st.playback = null;
                account.key = null; account.profile = null; saveAccount(); signReset();
                try { fs.unlinkSync(file('home.json')); } catch (e) { /* none */ }
                st.client = { state: 'signed-out' };
            }
        } else if (cmd === 'signout') {
            if (account) {
                log('signing out (this car\'s sign-in is deleted here)');
                toChild({ op: 'signout' });
                account = null;
                ['account.json', 'home.json'].forEach((n) => { try { fs.unlinkSync(file(n)); } catch (e) { /* none */ } });
                artForget(); st.playback = null; signReset();
                st.client = { state: 'signed-out' };
            }
        } else if (cmd === 'home') {
            // (the last home page at once, where the app asks for it: the real one follows)
            if (m.kept) return (ready() && readJson('home.json')) || { sections: [], deck: [], recent: [], none: true };
            return wrap(ask('home', {}, 40000).then((v) => { try { writeJson('home.json', v); } catch (e) { /* only a shortcut */ } return v; }), { sections: [], deck: [], recent: [] });
        } else if (cmd === 'section') {
            const q = { key: String(m.key).slice(0, 400), sort: String(m.sort || 'added'), unwatched: m.unwatched === true, start: Math.max(0, Number(m.start) || 0), size: Math.max(1, Math.min(120, Number(m.size) || 60)) };
            return wrap(ask('section', q, 40000), { total: 0, start: q.start, items: [] });
        } else if (cmd === 'children' && isKey(m.key) && (m.of == null || isKey(m.of))) {
            return wrap(ask('children', { key: String(m.key), of: m.of == null ? null : String(m.of) }, 40000), { key: String(m.key), items: [] });
        } else if (cmd === 'meta' && isKey(m.key)) {
            return wrap(ask('meta', { key: String(m.key) }, 30000), { item: null });
        } else if (cmd === 'streams' && isKey(m.key)) {
            return wrap(ask('streams', { key: String(m.key), quality: String(m.quality || 'auto') }, 45000), { key: String(m.key), items: [] });
        } else if ((cmd === 'keep' || cmd === 'forget') && isKey(m.key)) {
            return wrap(ask(cmd, { key: String(m.key), on: m.on !== false }, 20000));
        } else if (cmd === 'cues') {
            return wrap(ask('cues', { gen: Number(m.gen) || 0, from: Number(m.from) || 0 }, 10000), { gen: 0, from: 0, list: [] });
        } else if (cmd === 'search') {
            const q = String(m.q || '').slice(0, 80);
            return wrap(ask('search', { q }, 40000), { q, items: [] });
        } else if (cmd === 'art') {
            return art(m.path, m.w, m.h);
        } else if (cmd === 'watched' && isKey(m.key)) {
            return wrap(ask('watched', { key: String(m.key), on: m.on !== false }, 20000));
        } else if (cmd === 'play' && isKey(m.key)) {
            const p = { op: 'play', key: String(m.key), offset: m.offset == null ? null : Math.max(0, Number(m.offset) || 0), quality: QUALITY.indexOf(String(m.quality)) >= 0 ? String(m.quality) : 'auto', stream: /^[0-9a-f]{16}$/.test(String(m.stream)) ? String(m.stream) : null };
            toChild(p);
        } else if (cmd === 'seek') {
            toChild({ op: 'seek', pos: Math.max(0, Number(m.pos) || 0) });
        } else if (cmd === 'audio') {
            toChild({ op: 'audio', i: Number(m.i) });
        } else if (cmd === 'subtitle') {
            toChild({ op: 'subtitle', id: m.id == null ? null : String(m.id).slice(0, 12) });
        } else if (cmd === 'pause' || cmd === 'resume') {
            toChild({ op: cmd });
        } else if (cmd === 'stop') {
            toChild({ op: 'playback-stop' });
        } else if (cmd === 'refresh') {
            toChild({ op: 'refresh' });
        } else if (cmd === 'prefs') {
            const g = Number(m.gain);
            const p = { gain: isFinite(g) ? Math.max(0, Math.min(15, g)) : 6, even: m.even === true, subs: m.subs === true };
            if (!prefs || p.gain !== prefs.gain || p.even !== prefs.even || p.subs !== prefs.subs) {
                prefs = p;
                try { writeJson('prefs.json', prefs); } catch (e) { log('prefs: ' + e.message); }
                toChild({ op: 'prefs', prefs });
            }
        } else if (cmd === 'exit') { setTimeout(() => stop(0), 100); }
        return status();
    }
    function serve(srv) {
        srv.on('connection', (c) => {
            let buf = '';
            c.setEncoding('utf8');
            c.on('error', () => {});
            c.on('data', (d) => {
                buf += d;
                let i;
                while ((i = buf.indexOf('\n')) >= 0) {
                    const line = buf.slice(0, i); buf = buf.slice(i + 1);
                    let m = null;
                    try { m = JSON.parse(line); } catch (e) { m = { cmd: 'status' }; }
                    command(m).then((s) => { try { c.write(JSON.stringify(s) + '\n'); } catch (e) { /* gone */ } })
                        .catch((e) => { try { c.write(JSON.stringify({ version: VERSION, error: e.message }) + '\n'); } catch (x) { /* gone */ } });
                }
                if (buf.length > 65536) c.destroy();
            });
        });
    }

    function start() {
        log('aref-stremio ' + VERSION);
        startChild();
        if (ready()) toChild(runMsg());
        idleTimer = setInterval(() => {
            // the app has not asked for a while (left, closed by the car, crashed): the film waits; later it is stopped
            if (playing() && now() - lastReq > o.pauseMs) { log('the app is gone: the film pauses'); toChild({ op: 'pause' }); }
            if (st.playback && st.playback.state !== 'idle' && now() - lastReq > o.watchMs) {
                log('the app has not asked for ' + Math.round(o.watchMs / 1000) + ' s: stopping the film');
                toChild({ op: 'playback-stop' });
            }
            if (signing() && now() - lastReq > o.watchMs) { signReset(); toChild({ op: 'link-cancel' }); }
            if (!playing() && !signing() && now() - lastReq > IDLE_MS) { log('idle: ending'); stop(0); }
        }, Math.min(3000, Math.max(1000, Math.round(o.watchMs / 3))));
    }
    function stop(code) {
        if (stopping) return;
        stopping = true;
        clearInterval(idleTimer);
        toChild({ op: 'playback-stop' });
        player.killSync();
        // (the client tells the server the film stopped before it goes)
        setTimeout(() => { if (child) { try { child.kill('SIGTERM'); } catch (e) { /* gone */ } } }, o.exit === false ? 50 : 1200);
        if (o.exit !== false) setTimeout(() => process.exit(code || 0), 1500);
    }
    return { start, stop, serve, command, status };
}

if (require.main === module) {
    const svc = createService();
    const server = net.createServer();
    svc.serve(server);
    // systemd passes the socket as fd 3 (LISTEN_FDS); outside it, STR_SOCK
    if (process.env.LISTEN_FDS && Number(process.env.LISTEN_FDS) >= 1) server.listen({ fd: 3 });
    else {
        const p = process.env.STR_SOCK || '/run/aref-stremio.sock';
        try { fs.unlinkSync(p); } catch (e) { /* none */ }
        server.listen(p);
    }
    try { const g = require('./sockgroup').apply(process.env.STR_SOCK || '/run/aref-stremio.sock'); console.log('control socket: ' + (g === null ? 'root only' : 'group ' + g)); }
    catch (e) { console.log('control socket mode: ' + e.message); }
    svc.start();
    process.on('SIGTERM', () => svc.stop(0));
    process.on('SIGINT', () => svc.stop(0));
}

module.exports = { createService, VERSION, NET_UID };
