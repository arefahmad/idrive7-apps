'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * session.js - the film or episode that plays: its stream (chosen on its page, else the best one for the wanted quality), read through relay.js by the
 * player (tvh-player, started by the root service), its sound track and subtitles, and where it is, kept in the Stremio library (stremio.js progress).
 * (Made from Drivefin's session.js, clucraft/jellyfin-idrive, GPL-3.0-or-later.)
 *
 *   const ps = createSession({ sm, relay, log, sink, now });
 *   ps.play({ key, offset, quality, stream })   ps.seek(s) ps.pause() ps.resume() ps.stop()
 *   ps.audio(i) ps.subtitle(id)      a track by its number in the file; "x3" an add-on's subtitles; null none
 *   ps.cues(gen, from) -> { gen, from, list }      the subtitle lines known so far (the app draws them)
 *   ps.onPlayer(id, ev)   ps.status()   ps.setPrefs({ gain, even, subs })
 *   sink: { start(id, env), ctl(id, line), stop(id) }
 *
 * States: idle, loading, playing, buffering, paused, ended, error. A skip or another sound track is a new player from there. A stream that does not open
 * is followed by the next best one (FALLBACKS), unless it was chosen by hand. After 15 minutes paused the player goes; resume starts it again there.
 *
 * Plain Node 8.
 */
const RESTARTS = 4, RESTART_WINDOW_MS = 180000, SAVE_MS = 60000, PAUSE_KEEP_MS = 15 * 60000, END_MARGIN_S = 25, FALLBACKS = 3;
const STALL_WINDOW_MS = 240000, LONG_STALL_MS = 8000;
const PLAYING = ['loading', 'playing', 'buffering'];
const TEXT_LANG = /^(en|eng|english)/i;

function createSession(o) {
    const sm = o.sm, relay = o.relay, log = o.log || (() => {}), sink = o.sink, now = o.now || Date.now;
    const prefs = { gain: 6, even: false, subs: false };
    let ids = 0, cur = null, sticky = null, cueGen = 0;
    const st = { state: 'idle', error: null, at: now() };
    const set = (state, error) => { st.state = state; st.error = error || null; st.at = now(); };
    const save = (c, over) => { c.saved = now(); if (c.played && c.duration) c.book[over ? 'done' : 'at'](c.pos, c.duration); };

    async function start(c, at) {
        closePlayer(c);
        const gen = ++c.gen, mine = () => cur === c && c.gen === gen;
        c.pos = Math.max(0, Math.min(at || 0, c.duration ? Math.max(0, c.duration - 5) : at || 0));
        c.playerEnded = false; c.opened = false; c.audioError = null; c.videoError = null; c.lastError = null;
        newCues(c);
        set('loading');
        let r;
        try { r = await relay.open({ url: c.s.url, headers: c.s.headers }); } catch (e) { if (mine()) fail(c, e.message); return; }
        if (!mine()) return;
        const id = c.pid = ++ids;
        const env = { MGU_INPUT_URL: r.url, MGU_START_S: String(c.pos), MGU_AHEAD_S: '90', MGU_AHEAD_MB: '80', MGU_REBUFFER_MS: '5000' };
        if (c.audioI !== null) env.MGU_AUDIO_INDEX = String(c.audioI);
        if (c.subI !== null) env.MGU_SUB_INDEX = String(c.subI);
        if (c.subL || (sticky && sticky.sub)) env.MGU_SUB_LANG = String(c.subL || sticky.sub);
        sink.start(id, env);
        sink.ctl(id, 'gain ' + prefs.gain);
        if (prefs.even) sink.ctl(id, 'even on');
        if (st.state === 'paused') sink.ctl(id, 'pause');     // (paused before its player was there)
    }
    function closePlayer(c) { if (c.pid) { sink.stop(c.pid); c.pid = 0; } clearTimeout(c.pauseTimer); c.pauseTimer = null; }
    function fail(c, why) { if (cur !== c) return; save(c); closePlayer(c); relay.drop(); c.gen++; log('playback: ' + why); set('error', why); }
    /** broke while it played: again from there; never opened: the next best stream */
    function again(c, why) {
        // it went while it was paused: it stays paused, and resume starts it again there
        if (st.state === 'paused' && c.everPlayed) { closePlayer(c); c.gen++; log('playback: the player went while paused (' + (why || '?') + ')'); return; }
        if (!c.everPlayed) {
            const n = c.byHand ? null : c.rest.shift();
            if (n && c.fallbacks++ < FALLBACKS) { log('playback: ' + why + '; the next stream'); keepWants(c); c.s = n; c.audioI = c.subI = null; c.tracks = []; c.auto = false; c.subsX = []; c.subX = null; start(c, c.pos); listSubs(c); return; }
            fail(c, why || 'this stream does not play: choose another'); return;
        }
        const t = now();
        c.restarts = c.restarts.filter((x) => t - x < RESTART_WINDOW_MS);
        if (c.restarts.length >= RESTARTS) { fail(c, why || 'the film keeps stopping (the connection?)'); return; }
        c.restarts.push(t);
        log('playback: again from ' + Math.floor(c.pos) + ' s (' + (why || 'it ended early') + ')');
        start(c, c.pos);
    }

    /** the languages that play now go over to another stream of the same film */
    function keepWants(c) {
        const a = c.tracks.filter((t) => t.i === c.audioI)[0], s = c.tracks.filter((t) => t.i === c.subI)[0], x = c.subsX.filter((q) => q.id === c.subX)[0];
        if (a && a.lang) c.wantA = a.lang;
        if (c.tracks.length) c.wantS = s ? s.lang : x ? x.lang : c.subAsked ? null : c.wantS;
    }
    /** it ran dry while it played: the second time within a few minutes, or once for LONG_STALL_MS, a lighter stream takes over where it was (automatic quality, not one chosen by hand) */
    function stalled(c, long) {
        const t = now(), r = relay.state(), speed = (r && r.kbps) || 0;
        if (!long) { c.stalls = c.stalls.filter((x) => t - x < STALL_WINDOW_MS); c.stalls.push(t); }
        log('ran dry at ' + Math.floor(c.pos) + ' s (' + (c.s.kbps || '?') + ' kbit/s wanted, ' + (speed || '?') + ' given), ' + c.stalls.length + ' times' + (long ? ', for ' + Math.round((t - st.at) / 1000) + ' s' : ''));
        if (c.byHand || c.quality === 'best' || (!long && c.stalls.length < 2) || !c.s.kbps) return;
        const most = Math.min(c.s.kbps * 0.7, speed ? speed * 0.7 : Infinity);
        const light = c.rest.filter((s) => s.kbps && s.kbps <= c.s.kbps * 0.7 && s.kbps >= 500 && s.codec !== 'av1' && s.codec !== 'other' && !s.cam).sort((a, b) => b.kbps - a.kbps);
        const n = light.filter((s) => s.kbps <= most)[0] || light[light.length - 1];          // (none light enough: the lightest there is)
        if (!n) return;
        keepWants(c); c.everPlayed = false; c.fallbacks = 0;            // (should it not open, the next one is tried)
        c.stalls = []; c.rest = c.rest.filter((s) => s !== n); c.s = n; c.tracks = []; c.auto = false; c.audioI = c.subI = null; c.subX = null; c.subsX = []; c.subAsked = false;
        c.note = { at: t, text: 'Switched to a lighter version: the connection is slow here' };
        log('a lighter stream: ' + [n.res || '?', n.codec || '?', n.kbps + ' kbit/s'].join(' '));
        start(c, c.pos); listSubs(c);
    }

    /* ---------- subtitles ---------- */
    function newCues(c) { c.told = {}; if (c.subX) return; c.cues = []; c.cueGen = ++cueGen; }
    async function external(c, id) {
        try {
            const list = await sm.subtitleCues(c.key, c.s, id);
            if (cur !== c || c.subX !== id) return;
            c.cues = list; c.cueGen = ++cueGen; c.subError = null;
        } catch (e) { if (cur === c && c.subX === id) { c.subX = null; c.subError = e.message; log('subtitles: ' + e.message); } }
    }
    function listSubs(c) {
        const s = c.s;
        sm.subtitles(c.key, s).then((l) => {
            if (cur !== c || c.s !== s) return;
            c.subsX = l;
            pickSubs(c);
        }, (e) => log('subtitles: ' + e.message));
    }
    /** subtitles on by themselves (the setting, or those of the episode before): the file's own English text, else an add-on's */
    function pickSubs(c) {
        if (c.subAsked || c.subI !== null || c.subX) return;
        const want = c.wantS !== undefined ? c.wantS : sticky && sticky.show === c.show && sticky.sub !== undefined ? sticky.sub : prefs.subs ? 'eng' : null;
        if (!want) return;
        const same = (l) => (TEXT_LANG.test(want) ? TEXT_LANG.test(l) : l === want), own = c.tracks.filter((t) => t.type === 'sub' && t.ok && same(t.lang) && !/forced|sign/i.test(t.title))[0];
        if (own) { c.subAsked = true; own_(c, own); return; }
        const x = c.opened && c.subsX.filter((s) => same(s.lang))[0];
        if (x) { c.subAsked = true; c.subX = x.id; external(c, x.id); }
    }
    /** a text subtitle of the file itself: the player tells the lines of the usual languages from the start (told), so it is on at once (Aref, Jan 1: turning captions on made
     *  the film start anew and buffer); any other one needs the player started again with it */
    function own_(c, t) {
        c.subI = t.i; c.subL = t.lang; c.subX = null; c.cueGen = ++cueGen;
        if (t.told && c.pid) { c.cues = (c.told && c.told[t.i]) || (c.told[t.i] = []); return; }
        c.cues = []; const p = st.state === 'paused'; start(c, c.pos); if (p) pause();
    }
    function subtitle(id) {
        const c = cur;
        if (!c) return;
        const had = c.subI !== null, t = /^\d+$/.test(String(id)) ? c.tracks.filter((x) => x.type === 'sub' && x.ok && x.i === Number(id))[0] : null, x = c.subsX.filter((s) => s.id === id)[0];
        c.subAsked = true; c.subError = null;
        if (c.show) sticky = Object.assign({}, sticky && sticky.show === c.show ? sticky : { show: c.show }, { sub: t ? t.lang : x ? x.lang : null });
        c.subX = null; c.subI = t ? t.i : null; c.cues = []; c.cueGen = ++cueGen;
        if (t) own_(c, t); else if (x) { c.subX = x.id; external(c, x.id); }
        if (!t && had && c.pid) { /* the player goes on telling lines nobody asks for: dropped in onPlayer */ }
    }
    function audio(i) {
        const c = cur, t = c && c.tracks.filter((x) => x.type === 'audio' && x.ok && x.i === Number(i))[0];
        if (!t || c.audioI === t.i) return;
        c.audioI = t.i;
        if (c.show) sticky = Object.assign({}, sticky && sticky.show === c.show ? sticky : { show: c.show }, { audio: t.lang });
        const p = st.state === 'paused'; start(c, c.pos); if (p) pause();
    }
    /** the file's tracks are known: the language of the episode before, else English, where the file's first choice is another */
    function onTracks(c, list) {
        c.tracks = list.map((t) => ({ i: t.i, type: t.type, codec: String(t.codec), lang: String(t.lang || ''), title: String(t.title || ''), ch: t.ch || 0, ok: !!t.ok, def: !!t.def, told: !!t.told }));
        if (c.auto) return;
        c.auto = true;
        const a = c.tracks.filter((t) => t.type === 'audio' && t.ok && !/comment/i.test(t.title)), want = c.wantA ? c.wantA : sticky && sticky.show === c.show && sticky.audio ? sticky.audio : 'eng';
        const same = (l) => (TEXT_LANG.test(want) ? TEXT_LANG.test(l) : l === want), best = a.filter((t) => same(t.lang)).sort((x, y) => (y.def - x.def) || (y.ch - x.ch))[0] || a.filter((t) => t.def)[0] || a[0];
        if (best) c.audioI = best.i;
        const genWas = c.gen; pickSubs(c);
        // (told before the player opens its sound: another track than the one it takes itself is a quick new start)
        if (c.gen === genWas && best && best.i !== (a.filter((t) => t.def)[0] || c.tracks.filter((t) => t.type === 'audio')[0] || {}).i) start(c, c.pos);
    }

    /* ---------- what the app asks ---------- */
    async function play(p) {
        stop();
        const key = String(p.key), c = { key, item: { key, type: '', title: '' }, show: null, duration: 0, pos: 0, gen: 0, pid: 0, s: null, rest: [], fallbacks: 0, byHand: false, tracks: [], subsX: [], audioI: null, subI: null, subX: null, subAsked: false, auto: false,
            cues: [], cueGen: ++cueGen, restarts: [], stalls: [], note: null, played: false, everPlayed: false, quality: p.quality, next: null, saved: now(), book: sm.progress(key) };
        cur = c; set('loading');
        try {
            const it = await sm.meta(key);
            if (cur !== c) return;
            c.item = { key: it.key, type: it.type, title: it.title, year: it.year, thumb: it.thumb || null, index: it.index, parentIndex: it.parentIndex, parentKey: it.parentKey || null, grandparentKey: it.grandparentKey || null, grandparentTitle: it.grandparentTitle || null, grandparentThumb: it.grandparentThumb || null };
            c.show = it.grandparentKey || null; c.duration = it.duration || 0;
            let at = p.offset === null || p.offset === undefined ? it.viewOffset || 0 : Number(p.offset);
            if (!isFinite(at) || at < 0 || (c.duration && at > c.duration - 30)) at = 0;
            c.pos = at;
            const l = (await sm.streams(key, p.quality, sticky && sticky.show === c.show ? sticky.group : null, o.speed ? o.speed() : 0)).list, chosen = p.stream ? l.filter((s) => s.id === p.stream)[0] : null;
            if (cur !== c) return;
            c.byHand = !!chosen; c.s = chosen || l[0]; c.rest = l.filter((s) => s !== c.s && s.cached);
            if (c.show) sticky = Object.assign({}, sticky && sticky.show === c.show ? sticky : { show: c.show }, { group: c.s.group });
            log('play ' + it.type + ' from ' + Math.floor(at) + ' s, ' + [c.s.res || '?', c.s.codec || '?', c.s.hdr ? 'HDR' : '', c.s.kbps ? c.s.kbps + ' kbit/s' : '', c.s.addon].filter(Boolean).join(' ') + (chosen ? ' (chosen)' : ', best of ' + l.length));
            sm.next(key).then((n) => { if (cur === c && n) c.next = { key: n.key, title: n.title, index: n.index, parentIndex: n.parentIndex, thumb: n.thumb || null }; }, () => {});
            start(c, at);
            listSubs(c);
        } catch (e) { if (cur === c) { log('playback: ' + e.message); set('error', e.message); } }
    }
    function seek(s) { const c = cur, t = Number(s); if (c && c.s && isFinite(t)) { const p = st.state === 'paused'; start(c, Math.max(0, c.duration ? Math.min(t, c.duration - 5) : t)); if (p) pause(); } }
    function pause() {
        const c = cur;
        if (!c || PLAYING.indexOf(st.state) < 0) return;
        if (c.pid) sink.ctl(c.pid, 'pause');
        set('paused'); save(c);
        clearTimeout(c.pauseTimer);
        c.pauseTimer = setTimeout(() => { if (cur === c && st.state === 'paused') { log('paused long: the player goes'); closePlayer(c); relay.drop(); c.gen++; } }, o.pauseKeepMs || PAUSE_KEEP_MS);
        if (c.pauseTimer.unref) c.pauseTimer.unref();
    }
    function resume() {
        const c = cur;
        if (!c) return;
        if (st.state === 'paused' && c.pid) { clearTimeout(c.pauseTimer); sink.ctl(c.pid, 'resume'); set(!c.played ? 'loading' : c.dry ? 'buffering' : 'playing'); }
        else if (!c.s && st.state === 'error') play({ key: c.key, quality: c.quality });
        else if (c.s && (st.state === 'paused' || st.state === 'error')) { c.restarts = []; start(c, c.pos); }
        else if (c.s && st.state === 'ended') start(c, 0);
    }
    function stop() {
        const c = cur;
        if (!c) return Promise.resolve();
        if (st.state !== 'ended') save(c, true);
        closePlayer(c); relay.drop(); c.gen++;
        cur = null; set('idle');
        return Promise.resolve();
    }
    function setPrefs(p) {
        const g = Number(p && p.gain);
        if (isFinite(g)) prefs.gain = Math.max(0, Math.min(15, g));
        if (p && p.even !== undefined) prefs.even = !!p.even;
        if (p && p.subs !== undefined) prefs.subs = !!p.subs;
        if (cur && cur.pid) { sink.ctl(cur.pid, 'gain ' + prefs.gain); sink.ctl(cur.pid, prefs.even ? 'even on' : 'even off'); }
    }
    const beat = setInterval(() => { const c = cur; if (c && st.state === 'buffering' && now() - st.at >= LONG_STALL_MS && c.longAt !== st.at) { c.longAt = st.at; stalled(c, true); }
        if (c && cur === c && st.state === 'playing' && now() - c.saved >= (o.saveMs || SAVE_MS)) save(c); }, 1000);
    if (beat.unref) beat.unref();

    function onPlayer(id, ev) {
        const c = cur;
        if (!c || id !== c.pid || !ev) return;
        if (ev.ev === 'open') { c.video = ev.video || null; c.sound = ev.audio || null; if (ev.duration > 60) c.duration = ev.duration; c.opened = true; pickSubs(c); }
        else if (ev.ev === 'tracks') onTracks(c, ev.list || []);
        else if (ev.ev === 'cue') {
            const i = ev.i !== undefined ? Number(ev.i) : c.subI; if (i === null) return;
            const l = c.told[i] || (c.told[i] = c.subI === i && !c.subX ? c.cues : []); if (l.length < 6000) l.push([ev.s, ev.e, String(ev.t)]);
            if (c.subI === i && !c.subX) c.cues = l;
        }
        else if (ev.ev === 'tick') {
            c.ahead = ev.buffered || 0; c.dry = ev.state === 'buffering';
            if (typeof ev.pos === 'number' && ev.state !== 'starting') { c.pos = ev.pos; c.posAt = now(); }
            if (st.state === 'paused') return;
            if (ev.state === 'playing') { if (st.state !== 'playing') set('playing'); c.played = c.everPlayed = true; }
            else if (ev.state === 'buffering' && st.state === 'playing') { set('buffering'); stalled(c); }
        } else if (ev.ev === 'decoder' && ev.ok === false) c.videoError = ev.error || 'the decoder did not start';
        else if (ev.ev === 'audio' && ev.ok === false) c.audioError = ev.error || 'this sound does not play here';
        else if (ev.ev === 'error') c.lastError = ev.error || 'the player failed';
        else if (ev.ev === 'end' || ev.ev === 'exit') {
            if (c.playerEnded) return;
            c.playerEnded = true; c.pid = 0;
            if (c.played && c.duration && c.pos >= c.duration - END_MARGIN_S) { c.pos = c.duration; save(c, true); relay.drop(); set('ended'); return; }
            const r = relay.state();
            again(c, (r && r.error) || c.lastError || (ev.ev === 'exit' && ev.code !== 0 ? 'the player ended (' + (ev.signal || 'code ' + ev.code) + ')' : 'the stream ended early'));
        }
    }
    function cues(gen, from) { const c = cur; if (!c) return { gen: 0, from: 0, list: [] }; const f = gen === c.cueGen ? Math.max(0, Number(from) || 0) : 0; return { gen: c.cueGen, from: f, list: c.cues.slice(f, f + 1500) }; }
    function status() {
        const c = cur, r = c ? relay.state() : null;
        if (!c) return { state: st.state, error: st.error, at: st.at, item: null, pos: 0, duration: 0, gain: prefs.gain };
        return { state: st.state, error: st.error, at: st.at, item: c.item, pos: Math.round(c.pos * 100) / 100, posAt: c.posAt || 0, duration: c.duration, how: c.s ? sm.streamView(c.s).name : null, stream: c.s ? c.s.id : null,
            video: c.video || null, audioError: c.audioError, videoError: c.videoError, next: c.next, ahead: Math.round(c.ahead || 0), kbytes: r ? Math.round(r.bytes / 1024) : 0, waiting: !!(r && r.waiting), speed: (r && r.kbps) || 0, note: c.note, gain: prefs.gain,
            tracks: c.tracks, audio: c.audioI, subs: c.subsX, subtitle: c.subX || (c.subI !== null ? String(c.subI) : null), subError: c.subError || null, cues: { gen: c.cueGen, n: c.cues.length } };
    }
    return { play, seek, pause, resume, stop, audio, subtitle, cues, setPrefs, onPlayer, status, active: () => !!cur, close: () => { stop(); clearInterval(beat); } };
}
module.exports = { createSession, PLAYING };
