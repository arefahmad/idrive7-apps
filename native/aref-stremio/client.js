'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * client.js - the Stremio client, a child of service.js running as the tool's internet uid (component.json "uids": mgu-uplink routes it, never root).
 * It holds no file of its own: the account comes from the parent over IPC, and everything it learns goes back the same way.
 * (Made from Drivefin's client.js, clucraft/jellyfin-idrive, itself after amn-iptv's; GPL-3.0-or-later.)
 *
 *   parent -> { op: 'run', account: { key, master } } | { op: 'signout' } | { op: 'refresh' } | { op: 'link-start' } | { op: 'link-cancel' }
 *             | { op: 'profile', master, id, pin } | { op: 'play', key, offset, quality, stream } | { op: 'pause' | 'resume' | 'playback-stop' } | { op: 'seek', pos }
 *             | { op: 'audio', i } | { op: 'subtitle', id } | { op: 'prefs', prefs } | { op: 'player', id, ev } | { op: 'ask', id, what, ... }
 *   child  -> { ev: 'status', status } | { ev: 'link', link } | { ev: 'linked', key, user, profiles } | { ev: 'profile', ok, id, key, error }
 *             | { ev: 'playback', status } | { ev: 'player-start', id, env } | { ev: 'player-ctl', id, line } | { ev: 'player-stop', id }
 *             | { ev: 'log', line } | { ev: 'ready', uid } | { ev: 'answer', id, ok, value | error }
 *
 * The sign-in is Stremio's own link: a code and a QR code on the screen, opened on a phone that is signed in; no password is typed in the car.
 *
 * Plain Node 8.
 */
const { createNet } = require('./netx');
const { createStremio } = require('./stremio');
const { createSession } = require('./session');
const { createRelay } = require('./relay');
const { cover } = require('./art');

const send = (m) => { try { if (process.connected) process.send(m); } catch (e) { /* the parent is gone */ } };
const log = (line) => send({ ev: 'log', line: String(line).replace(/https?:\/\/\S+/g, '(address)').replace(/(no address for|altname[^.]*?) \S+/gi, '$1 (server)') });       // (an add-on's address can hold a key)

const nx = createNet({ leasePath: process.env.STR_LEASE || undefined, systemDns: process.env.STR_SYSTEM_DNS === '1' });
const sm = createStremio({ nx, log, api: process.env.STR_API || undefined, link: process.env.STR_LINK || undefined });
const relay = createRelay({ nx, log });
const sink = {
    start(id, env) { send({ ev: 'player-start', id, env }); },
    ctl(id, line) { send({ ev: 'player-ctl', id, line }); },
    stop(id) { send({ ev: 'player-stop', id }); },
};
// what the connection gave lately (kbit/s): kept by the parent, for the next film's choice of stream
let speed = 0, speedAt = Date.now() - 90000, speedTold = 0;
const ps = createSession({ sm, relay, log, sink, speed: () => speed });
setInterval(() => { const r = relay.state(), k = r && r.kbps; if (k > 0) { const told = speed; speed = k; if (Date.now() - speedAt > 120000 && Math.abs(k - (speedTold || told)) > k * 0.15) { speedAt = Date.now(); speedTold = k; send({ ev: 'speed', kbps: k }); } } }, 5000);
const offline = (e) => (e && (e.code === 'EOFFLINE' || e.code === 'ENODNS') ? 'No internet: connect the head unit (MGU Store, Settings) and try again' : String(e && e.message || e));

/* ---------- the account ---------- */
const RETRY_MIN = Number(process.env.STR_RETRY_MS) || 5000, CHECK_MS = 30 * 60000;
const st = { state: 'signed-out', error: null, addons: 0, since: Date.now() };
let account = null, timer = null, backoff = RETRY_MIN;
function status() { send({ ev: 'status', status: JSON.parse(JSON.stringify(st)) }); }
function setState(state, error) { st.state = state; st.error = error || null; st.since = Date.now(); status(); }
let lastSent = '';
function playbackStatus() { const j = JSON.stringify(ps.status()); if (j !== lastSent) { lastSent = j; send({ ev: 'playback', status: JSON.parse(j) }); } }
setInterval(playbackStatus, 500);

async function connect() {
    clearTimeout(timer);
    const a = account;
    if (!a) return;
    try {
        if (st.state !== 'connected') setState('connecting');
        await sm.user(a.key);
        st.addons = (await sm.addons()).length;
        if (account !== a) return;
        backoff = RETRY_MIN;
        if (st.state !== 'connected') setState('connected'); else status();
        timer = setTimeout(connect, CHECK_MS);
    } catch (e) {
        if (account !== a) return;
        if (e.code === 'EAUTH') { ps.stop(); setState('refused', e.message); return; }
        if (st.state !== 'connected') setState('error', offline(e));          // (signed in and working: the road's gaps are each page's own to say)
        log('stremio: ' + e.message);
        timer = setTimeout(connect, backoff);
        backoff = Math.min(60000, backoff * 2);
    }
}
function run(a) { account = { key: String(a.key), master: String(a.master || a.key) }; sm.use(account); st.state = 'connecting'; connect(); faces(account); }
/** the profiles again (a name or a picture changed on the phone, or a sign-in from before the pictures were kept) */
function faces(a) { sm.user(a.master).then((u) => { if (account === a) send({ ev: 'faces', face: u.face, profiles: u.profiles }); }, () => { /* as they were */ }); }

/* ---------- signing in: a link and its code ---------- */
let link = null;
function linkStatus(extra) { send({ ev: 'link', link: link ? { code: link.code, link: link.link, error: null } : extra || null }); }
async function linkStart() {
    linkCancel(true);
    const mine = link = { code: null, link: null, timer: null, until: Date.now() + 30 * 60000 };
    try {
        const r = await sm.linkCreate();
        if (link !== mine) return;
        mine.code = r.code; mine.link = r.link;
        log('sign-in: a link is on the screen');
        linkStatus();
        const poll = async () => {
            if (link !== mine) return;
            if (Date.now() > mine.until) { link = null; linkStatus({ error: 'the code ran out: ask for a new one' }); return; }
            let key = null;
            try { key = await sm.linkRead(mine.code); } catch (e) { /* asked again */ }
            if (link !== mine) return;
            if (!key) { mine.timer = setTimeout(poll, 3000); return; }
            try {
                const u = await sm.user(key);
                if (link !== mine) return;
                link = null;
                log('sign-in: done, profiles ' + u.profiles.length);
                send({ ev: 'linked', key, user: u.name, face: u.face, profiles: u.profiles });
                linkStatus(null);
            } catch (e) { if (link === mine) { link = null; linkStatus({ error: offline(e) }); } }
        };
        mine.timer = setTimeout(poll, 3000);
    } catch (e) { if (link === mine) { link = null; log('sign-in: ' + e.message); linkStatus({ error: offline(e) }); } }
}
function linkCancel(quiet) { if (link) { clearTimeout(link.timer); link = null; if (!quiet) linkStatus(null); } }
function profile(m) {
    sm.profileKey(String(m.master), m.id, m.pin).then((key) => send({ ev: 'profile', ok: true, id: m.id, key }), (e) => { log('profile: ' + e.message); send({ ev: 'profile', ok: false, id: m.id, error: offline(e) }); });
}

/* ---------- what the app asks ---------- */
async function answer(m) {
    // (a picture needs no account: the profiles' own show before one is opened)
    if (m.what !== 'art' && (!account || st.state !== 'connected')) throw new Error(st.state === 'refused' ? 'sign in again' : st.error || 'not connected to Stremio yet');
    switch (m.what) {
    case 'home': return sm.home();
    case 'section': return sm.section(String(m.key), { sort: m.sort, unwatched: !!m.unwatched, start: m.start, size: m.size });
    case 'children': return { key: String(m.key), items: await sm.children(m.key, m.of || null) };
    case 'meta': return { item: await sm.meta(m.key) };
    case 'keep': await sm.keepIn(m.key, !!m.on); return { key: String(m.key), on: !!m.on };
    case 'forget': await sm.forget(m.key); return { key: String(m.key) };
    case 'streams': { const r = await sm.streams(m.key, m.quality, null, speed); return { key: m.key, items: r.list.slice(0, 40).map(sm.streamView) }; }
    case 'search': return { q: String(m.q || ''), items: await sm.search(String(m.q || '')) };
    case 'cues': return ps.cues(m.gen, m.from);
    case 'art': {
        const w = Math.max(16, Math.min(1024, Math.round(Number(m.w)) || 176)), h = Math.max(16, Math.min(1024, Math.round(Number(m.h)) || 264));
        return { w, h, img: cover(await sm.image(String(m.path || '')), w, h).toString('base64') };
    }
    case 'watched': await sm.setWatched(m.key, !!m.on); return { key: String(m.key), on: !!m.on };
    default: throw new Error('unknown question');
    }
}

process.on('message', (m) => {
    if (!m || typeof m.op !== 'string') return;
    switch (m.op) {
    case 'run': if (m.speed > 0) speed = Number(m.speed); run(m.account); break;
    case 'link-start': linkStart(); break;
    case 'link-cancel': linkCancel(); break;
    case 'profile': profile(m); break;
    case 'signout': linkCancel(true); ps.stop(); clearTimeout(timer); account = null; setTimeout(() => { if (!account) sm.use(null); }, 4000); setState('signed-out'); break;      // (the place is saved first)
    case 'refresh': sm.refresh(); if (account) connect(); break;
    case 'play': if (account) ps.play(m); break;
    case 'pause': ps.pause(); break;
    case 'resume': ps.resume(); break;
    case 'seek': ps.seek(m.pos); break;
    case 'audio': ps.audio(m.i); break;
    case 'subtitle': ps.subtitle(m.id); break;
    case 'playback-stop': ps.stop(); break;
    case 'prefs': if (m.prefs) ps.setPrefs(m.prefs); break;
    case 'player': ps.onPlayer(m.id, m.ev); if (!m.ev || m.ev.ev !== 'cue') playbackStatus(); break;
    case 'ask':
        Promise.resolve().then(() => answer(m)).then((value) => send({ ev: 'answer', id: m.id, ok: true, value }), (e) => {
            if (e && e.code === 'EAUTH' && st.state === 'connected') setState('refused', e.message);
            send({ ev: 'answer', id: m.id, ok: false, error: offline(e) });
        });
        break;
    default: break;
    }
});
process.on('disconnect', () => process.exit(0));
process.on('uncaughtException', (e) => { log('client: ' + (e && e.stack || e)); setTimeout(() => process.exit(1), 50); });
process.on('unhandledRejection', (e) => log('client: ' + (e && e.message || e)));
send({ ev: 'ready', uid: process.getuid ? process.getuid() : null });
status();
