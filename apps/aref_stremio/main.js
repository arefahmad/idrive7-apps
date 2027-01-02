'use strict';
/**
 * Stremio (aref_stremio): films and shows from your own Stremio account and add-ons on the centre screen. An unofficial app, not affiliated with Stremio.
 *
 * The Stremio service (native/aref-stremio, a root tool from the same repository) holds the sign-in, asks Stremio and the add-ons, and plays: tvh-player
 * decodes on the GPU into /dev/shm/mgu-video-aref-stremio and plays the sound into SmartXbar's CarLife input. This app is the screen: it asks the service
 * (svc.js), keeps what it learns (store.js), draws the pages (ui.js) and the subtitles, shows the video file through the kit's renderer connection, routes
 * the sound to the speakers (caraudio.js) and skips on the steering wheel's buttons.
 *
 * The picture shows while the car is parked (drivegate.js). The setting "Video while driving" lets a passenger watch, once its disclaimer was accepted
 * with the car parked. The sound plays either way.
 *
 * Made from Drivefin (clucraft/jellyfin-idrive, MIT), itself after M850i-amn's IPTV app: see NOTICE. Node 8 only.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const FS = require('./kit/fullscreen');
const G = require('./kit/gauges');
const record = require('./kit/record');
const fonts = require('./kit/fonts');
const pack = require('./kit/pack');
const { RenderClient } = require('./kit/renderd');
const svc = require('./svc');
const { createStore } = require('./store');
const { createUi } = require('./ui');
const DG = require('./drivegate');
const { createCarAudio } = require('./caraudio');
const { createFullView } = require('./fullview');
const { createPointerView } = require('./pointerview');
const { createPad, createMode, MODE } = require('./pad');

const VERSION = '0.3.1';
const W = 1600, H = 520;
const VID = 7, VIDEO_FILE = '/dev/shm/mgu-video-aref-stremio';
const VOL_MAX = 60, VOL_HOLD_MS = 1800;        // (as in Car Lyrics)
const WHEEL_IFACE = 'de.bmw.infotainment.controlelements.SteeringWheelPushButton', WHEEL_FIELD = 'statusSearchSwitch1';

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        const guard = (name, fn) => function () {
            try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; }
        };
        try {
            /* ---------- fonts: Inter (OFL), packed with the app ---------- */
            let F_BOLD = 'bold', F_MED = 'label';
            try {
                const dirs = [path.join(__dirname, 'fonts'), path.join(__dirname, 'data', 'fonts')];
                const src = pack.open(fs.existsSync(dirs[0] + '.pack') || fs.existsSync(dirs[0]) ? dirs[0] : dirs[1]);
                if (fonts.register('cl_bold', src.json('cl_bold.json'))) F_BOLD = 'cl_bold';
                if (fonts.register('cl_med', src.json('cl_med.json'))) F_MED = 'cl_med';
            } catch (e) { log.warn('fonts: ' + e.message); }
            const B = { font: F_BOLD, literal: true }, M = { font: F_MED, literal: true };

            /* ---------- what the app knows (store.js) and the service ---------- */
            const S = createStore({ ask: svc.ask, setImage: record.setImage, settings, log });
            const sendPrefs = () => svc.ask({ cmd: 'prefs', gain: Number(settings.get('gain')) || 0, even: settings.get('even') === true, subs: settings.get('subs') === true }).catch(() => {});

            /* ---------- may the picture show (drivegate.js) ---------- */
            const gate = DG.watch(ctx.signals, log, DG.createGate());
            const consent = DG.createConsent(path.join(ctx.dataDir, 'passenger.json'));
            // the setting without its disclaimer accepted (an older file, a copied settings.json): off
            if (settings.get('motion') === true && !consent.given()) { try { settings.set('motion', false); } catch (e) { log.warn('motion: ' + e.message); } }
            const pictureAllowed = () => DG.pictureAllowed(gate, settings.get('motion') === true, consent);
            let consentFrom = 'home';
            function askConsent() {
                if (S.page !== 'consent') { consentFrom = S.page === 'link' ? 'home' : S.page; S.page = 'consent'; S.picker = null; }
                // the kit's settings are drawn over the page: closed, so the disclaimer is what shows next
                try { if (ctx.display && typeof ctx.display.closeSheet === 'function') ctx.display.closeSheet(); } catch (e) { /* the HMI's own settings screen: its back shows it */ }
            }
            const consentHandlers = {
                accept: guard('consent', () => {
                    // only with the car parked: not something to tap through on the move
                    if (!gate.parked()) { S.say('Park the car first (selector in P)'); return; }
                    if (!consent.accept()) { S.say('Could not save this: the setting stays off'); settings.set('motion', false); }
                    else { log.info('video while driving: the disclaimer was accepted'); S.say('Video while driving is on, for a passenger'); }
                    S.page = consentFrom;
                }),
                decline: guard('consent', () => { consent.clear(); settings.set('motion', false); S.page = consentFrom; }),
            };
            function motionChanged() {
                if (settings.get('motion') === true) { if (!consent.given()) askConsent(); }
                else { consent.clear(); if (S.page === 'consent') S.page = consentFrom; }
            }

            settings.onChange(guard('settings', (k) => {
                if (k === 'gain' || k === 'even' || k === 'subs') sendPrefs();
                if (k === 'motion') motionChanged();
                if (k === 'quality') { if (S.detail) S.loadStreams(S.detail); if (S.active()) S.say('The new quality is used from the next film'); }
                if (k === 'signout' && settings.get('signout') === 'yes') { settings.set('signout', 'no'); S.signOut(); }
                if (k === 'who' && settings.get('who') === 'yes') { settings.set('who', 'no'); S.switchProfile(); }
            }));

            /* ---------- the sound on the speakers, the steering wheel ---------- */
            const audio = createCarAudio(ctx.signals, log, path.join(ctx.dataDir, 'audio.json'));
            const audioSync = () => audio.want(S.playing());
            process.once('exit', () => { try { audio.want(false); } catch (e) { /* ending */ } });
            // the wheel's skip while a film plays: right 30 s on, left 10 s back, on release (as found in the car by
            // aurelmarius' Media Probe: ..._SKIP_RECHTS / ..._SKIP_LINKS while down, KEINE_AKTION once let go)
            let wheelDown = 0;
            function onWheel(v) {
                const val = v && typeof v === 'object' ? v.operationPushButtonAudioAutomaticTuningSteeringWheel : v;
                if (typeof val !== 'string') return;
                if (/SKIP_RECHTS/.test(val)) { wheelDown = 1; return; }
                if (/SKIP_LINKS/.test(val)) { wheelDown = -1; return; }
                if (/KEINE_AKTION/.test(val) && wheelDown) {
                    const d = wheelDown; wheelDown = 0;
                    if (settings.get('wheel') !== false && S.playing()) S.skip(d > 0 ? 30 : -10);
                }
            }
            if (ctx.signals && ctx.signals.watch) {
                const h = {}; h[WHEEL_FIELD] = guard('wheel', onWheel);
                ctx.signals.watch(WHEEL_IFACE, '1', h, log).catch(() => {});
            }

            /* ---------- the service's status, once a second (twice while a film is on) ---------- */
            let lastPoll = 0;
            setInterval(guard('poll', () => {
                const t = Date.now();
                if (t - lastPoll < (S.active() ? 450 : 950)) return;
                lastPoll = t;
                S.poll().then(guard('after poll', audioSync));
            }), 250);
            S.poll().then(guard('after poll', audioSync));
            setTimeout(sendPrefs, 1500);

            /* ---------- the video file, named to the renderer ---------- */
            // named once the renderer can show video and the player has made the file, and again whenever the file is
            // another one: the service deletes it when a film ends and the next player makes a new one, and the
            // renderer keeps the file it opened (IPTV 0.2: a channel change left the last channel's picture up)
            let videoIno = null;
            function videoReady() {
                const g = ctx.display && ctx.display.gpu;
                if (!g || !g.ready || !g.native || !g.info || !g.info.video) return false;
                let ino = null;
                try { ino = fs.statSync(VIDEO_FILE).ino; } catch (e) { /* not made yet, or between two films */ }
                if (ino == null) return false;
                if (ino !== videoIno) {
                    g.video(VID, VIDEO_FILE); fv.video(VID, VIDEO_FILE); videoIno = ino;
                    log.info('video: ' + VIDEO_FILE + ' (inode ' + ino + ') named to the renderer');
                }
                return true;
            }

            /* ---------- touch: the progress bar takes a whole gesture, everything else is a tap or the kit's scroll ---------- */
            let scrub = null;
            const onDrag = guard('touch', (phase, x, y) => {
                const sb = ui2.scrub;
                if (phase === 1) scrub = S.page === 'player' && sb && x >= sb.x && x < sb.x + sb.w && y >= sb.y && y < sb.y + sb.h ? sb : null;
                if (!scrub) return false;
                const pos = Math.max(0, Math.min(scrub.dur - 5, (x - scrub.x0) / scrub.bw * scrub.dur));
                if (phase === 3) { scrub = null; S.seek(pos); }
                else { S.seekTo = { pos, at: Date.now() }; S.overlayUntil = Date.now() + 6000; }
                return true;
            });
            // over the full view, the kit's page (claimed first, under it) gets the touches: they go to the full view,
            // from the page's logical px to the screen's (as mgu-render places it) and on to the view's
            if (typeof ctx.onTouch === 'function') ctx.onTouch(guard('touch', (phase, x, y) => {
                const pl = ctx.display && ctx.display.place;
                if (!fv.shown() || !pl) return onDrag(phase, x, y);
                const sx = (pl.x || 0) + (pl.ox || 0) + x * pl.scale, sy = (pl.y || 0) + (pl.oy || 0) + y * pl.scale;
                fv.touch(phase, sx / fv.scale, sy / fv.scale);
                return true;
            }));
            // on the full view (fullview.js) the targets are its own; on the page, the kit's
            const btn = (cv, key, x, y, w, h, fn, r) => (cv.fv ? (cv.fv.push({ key, x: x - 4, y: y - 4, w: w + 8, h: h + 8, run: guard(key, fn) }), cv)
                : FS.button(cv, key, x, y, w, h, guard(key, fn), { r: r != null ? r : 16, slop: 4 }));

            /* ---------- the player over the whole screen (fullview.js) ---------- */
            // the controller there: press plays or pauses, a turn skips 10 s a click (sent once the knob rests),
            // pushed right 30 s on, left back to the page before
            let turned = 0, turnTimer = null, knobAt = 0, pv = null;
            const fv = createFullView({ RenderClient, Recorder: record.Recorder, appId: 'aref_stremio', log, W, off: 'MGU_EMU_CLOSED' in process.env, onLayer: () => { if (pv) pv.top(); },
                onTouch: onDrag,
                onCcu: guard('controller', (c) => {
                    S.overlayUntil = Date.now() + 6000;
                    // a list is open: the knob moves it, a press takes the row under the pointer or closes it
                    if (S.picker) {
                        if (c.turn && ui2.scroll(c.turn * 70)) moved = true;
                        if (c.press) { const t = P.shown && ui2.under(lastTargets, P.x, P.y); if (t) t.run(); else S.picker = null; }
                        if (c.tilt === 'W') S.picker = null;
                        return;
                    }
                    if (c.press) S.pauseResume();
                    if (c.tilt === 'W') S.back();
                    else if (c.tilt === 'E') S.skip(30);
                    if (c.turn) {
                        turned += c.turn;
                        const p = S.pb();
                        if (p && p.duration) S.seekTo = { pos: Math.max(0, Math.min(p.duration - 5, S.position() + c.turn * 10)), at: Date.now(), hold: true };
                        clearTimeout(turnTimer);
                        turnTimer = setTimeout(guard('turn', () => { turned = 0; if (S.seekTo) S.seek(S.seekTo.pos); }), 700);
                    }
                }), onKnob: () => { knobAt = Date.now(); } });
            const fvWanted = () => S.page === 'player' && ui.isVisible('MAIN') && !ui.isVisible('SETTINGS') && (!ui.hasFocus || ui.hasFocus('MAIN'));
            // while the full view is up the page's own layer is hidden: mgu-render puts a layer on top when its connection
            // makes it, and the page's reconnects put it back over the picture, black, with the kit's header; hidden, it
            // also claims no touch. The kit shows it again on its own events only, so it is shown again here once the
            // full view goes (as IPTV does, found in the car)
            let pageHidden = false;
            function syncFull() {
                fv.update(fvWanted());
                const g = ctx.display && ctx.display.gpu;
                if (!g) return;
                const hide = fv.shown();
                if (hide && g.visible) { g.show(false); pageHidden = true; }
                else if (!hide && pageHidden) {
                    pageHidden = false;
                    if (typeof ctx.display._syncVisible === 'function') ctx.display._syncVisible(); else g.show(true);
                }
            }
            ui.onVisible(guard('fullview', syncFull));
            setInterval(guard('fullview', syncFull), 500);

            /* ---------- the pages (ui.js) ---------- */
            const ui2 = createUi({ S, B, M, btn, env: {
                W, VID, version: VERSION, videoReady, pictureAllowed,
                parked: () => gate.parked(), parkedWhy: () => gate.why(), audio: () => audio.state(), subsize: () => settings.get('subsize'),
            } });

            /* ---------- the car's volume while it is turned (as Car Lyrics shows it: the car's own bar does not come over this screen) ---------- */
            (async () => {
                if (!ctx.signals || !ctx.signals.proxy || !ctx.signals.on) return;
                let last = null;
                const from = Date.now();
                try {
                    const vp = await ctx.signals.proxy('org.genivi.am.commandinterface.CommandControl', '1');
                    await ctx.signals.on(vp, 'volumeChanged', guard('volume', (v) => {
                        const n = Number(v && v.volume);
                        if (!isFinite(n) || (v.sinkID !== undefined && v.sinkID !== 1)) return;
                        // (only a real change: the first value, and the same one sent again at a pause, show nothing)
                        if (n !== last && (last !== null || Date.now() - from > 4000)) { const t = Date.now(); S.vol = { n, max: VOL_MAX, at: S.vol && t < S.vol.until ? S.vol.at : t, until: t + VOL_HOLD_MS }; moved = true; }
                        last = n;
                    }), log);
                } catch (e) { log.info('volume: not available (' + (e && e.message || e) + ')'); }
            })();

            /* ---------- leaving the app: the film pauses, picture and sound (its settings count as in the app) ---------- */
            let inside = null, leftAt = 0;
            const here = () => ui.isVisible('MAIN') || ui.isVisible('SETTINGS');
            function presence() {
                const h = !!here(), t = Date.now();
                if (h) { if (inside === false) log.info('back in the app'); inside = true; leftAt = 0; if (S.awayPaused && !(S.pb() && S.pb().state === 'paused')) S.awayPaused = false; return; }
                if (inside === null) return;                    // (not shown yet)
                if (!leftAt) { leftAt = t; return; }
                if (inside && t - leftAt >= 600) { inside = false; if (S.playing()) { log.info('left the app: the film pauses'); S.away(); } else S.nextAt = 0; }
                else if (!inside && S.playing() && !S.awayPaused) S.away();       // (it was still starting when the app was left)
            }
            ui.onVisible(guard('presence', presence));
            setInterval(guard('presence', presence), 400);
            if (typeof ctx.onShutdown === 'function') ctx.onShutdown(() => { S.away(); return touch.want(false); });

            /* ---------- the touch surface on the knob: a pointer, as a mouse (pad.js) ---------- */
            // P: the pointer on the page's (or the full view's) own px; it hides a while after the last move
            const P = { x: W / 2, y: 300, shown: false, at: 0, down: false }, full = () => S.page === 'player' && fv.shown();
            let lastTargets = [], lastA = null, moved = false;
            // the pointer's own layer (pointerview.js), made after the page's and the full view's: over both
            if (!('MGU_EMU_CLOSED' in process.env)) {
                pv = createPointerView({ RenderClient, Recorder: record.Recorder, appId: 'aref_stremio', log });
                const g0 = ctx.display && ctx.display.gpu; if (g0 && typeof g0.on === 'function') g0.on('ready', () => pv.top());
            }
            function showPointer() {
                if (!pv || !pv.ready()) return false;
                if (!P.shown || !here() || ui.isVisible('SETTINGS')) { pv.set(null); return true; }
                const f = full(), pl = (ctx.display && ctx.display.place) || { x: 0, y: 0, ox: 70, oy: 51, scale: 1.17 }, k = f ? fv.scale : pl.scale, ox = f ? 0 : (pl.x || 0) + (pl.ox || 0), oy = f ? 0 : (pl.y || 0) + (pl.oy || 0);
                const T = ui2.under(lastTargets, P.x, P.y), hot = T && !/^(p_pic|pk_out)/.test(T.key) ? { x: ox + (T.x - 2) * k, y: oy + (T.y - 2) * k, w: (T.w + 4) * k, h: (T.h + 4) * k, r: Math.min(20, T.h / 2) * k } : null;
                pv.set({ x: ox + P.x * k, y: oy + P.y * k, down: P.down, hot });
                return true;
            }
            const area = () => (full() ? { x0: 6, y0: 6, x1: W - 6, y1: fv.H - 6, k: fv.scale } : lastA ? { x0: lastA.x - 10, y0: lastA.y - 6, x1: lastA.right + 10, y1: lastA.bottom + 6, k: (ctx.display && ctx.display.place && ctx.display.place.scale) || 1.17 } : { x0: 0, y0: 0, x1: W, y1: H, k: 1.17 });
            // the page and the full view have their own px: the pointer stays where it is on the glass
            let wasFull = false;
            function samePlace() {
                const f = full(), pl = (ctx.display && ctx.display.place) || { x: 0, y: 0, ox: 70, oy: 51, scale: 1.17 };
                if (f === wasFull) return;
                wasFull = f;
                const ox = (pl.x || 0) + (pl.ox || 0), oy = (pl.y || 0) + (pl.oy || 0);
                if (f) { P.x = (ox + P.x * pl.scale) / fv.scale; P.y = (oy + P.y * pl.scale) / fv.scale; } else { P.x = (P.x * fv.scale - ox) / pl.scale; P.y = (P.y * fv.scale - oy) / pl.scale; }
                const a = area(); P.x = Math.max(a.x0, Math.min(a.x1, P.x)); P.y = Math.max(a.y0, Math.min(a.y1, P.y));
            }
            { const g = ctx.display && ctx.display.gpu; if (g && typeof g.on === 'function') { let k0 = null; g.on('ccu', guard('knob', (c) => { const k = Number(c.frontRotaryEncoderOperation), pb = Number(c.frontRotaryEncoderPushButton); if ((k0 !== null && k !== k0) || pb === 1 || pb === 2) knobAt = Date.now(); k0 = k; })); } }
            const wake = () => {
                const t = Date.now(); P.at = t; P.shown = true;
                // (the page is drawn for it only when its controls come up, or when it has to draw the pointer itself)
                if (S.page === 'player' && t > S.overlayUntil - 2500) { if (t > S.overlayUntil) moved = true; S.overlayUntil = t + 5000; }
                if (!showPointer()) moved = true;
            };
            const pad = createPad({
                move: guard('pad', (dx, dy) => { const a = area(); if (!P.shown && Date.now() - P.at > 60000) { P.x = (a.x0 + a.x1) / 2; P.y = (a.y0 + a.y1) / 2; } P.x = Math.max(a.x0, Math.min(a.x1, P.x + dx / a.k)); P.y = Math.max(a.y0, Math.min(a.y1, P.y + dy / a.k)); wake(); }),
                tap: guard('pad', () => {
                    if (Date.now() - knobAt < 450) return;          // (the finger that presses or turns the knob touches its top too)
                    if (!P.shown) { wake(); return; }               // (the first tap shows where it is)
                    wake(); P.down = true; setTimeout(() => { P.down = false; if (!showPointer()) moved = true; }, 120);
                    const t = ui2.under(lastTargets, P.x, P.y), sb = ui2.scrub;
                    if (S.page === 'player' && !S.picker && sb && P.x >= sb.x && P.x < sb.x + sb.w && P.y >= sb.y && P.y < sb.y + sb.h) { S.seek(Math.max(0, Math.min(sb.dur - 5, (P.x - sb.x0) / sb.bw * sb.dur))); return; }
                    if (t) t.run();
                }),
                scroll: guard('pad', (dy) => { if (ui2.scroll(dy)) moved = true; }),
            });
            const touch = createMode(ctx.signals, log), padOn = () => here() && !ui.isVisible('SETTINGS') && (!ui.hasFocus || ui.hasFocus('MAIN')) && settings.get('pad') !== false;
            if (ctx.signals && ctx.signals.watch) Promise.resolve(ctx.signals.watch('de.bmw.infotainment.ControllerElements', '1', { ZBETouchFrontSide: guard('pad', (v) => {
                if (!padOn()) { pad.reset(); return; }
                if (v && v.statusSystemModeFrontSide !== MODE) touch.lost();
                pad.feed(v);
            }) }, log)).catch((e) => log.warn('touch surface: ' + (e && e.message || e)));
            setInterval(guard('pad', () => { touch.want(padOn()); if (P.shown && Date.now() - P.at > 4500) P.shown = false; if (!showPointer()) moved = moved || P.shown; }), 400);

            /* ---------- the kit: its bar buttons (where it cannot run the screen), back, scrolling ---------- */
            FS.setup(ctx);
            ui.onClick('BTN_HOME', guard('home', () => { if (S.signedIn()) { S.top('home'); S.loadHome(false); } }));
            ui.onClick('BTN_NOW', guard('now', () => { if (S.active()) { S.go('player'); S.overlayUntil = Date.now() + 6000; } }));
            ui.onClick('BTN_PLAYPAUSE', guard('playpause', () => S.pauseResume()));
            ui.onClick('BTN_STOP', guard('stop', () => S.stop()));
            if (typeof ctx.onBack === 'function') ctx.onBack(guard('back', () => S.back()));
            // (drawn at once, each step: it waited for the next of 10 looks a second, and lists stuttered under the finger)
            if (typeof ctx.onScroll === 'function') ctx.onScroll(guard('scroll', (dy) => { const r = ui2.scroll(dy); if (r) moved = true; return r; }));

            /* ---------- the frame ---------- */
            // up to 60 looks a second while a list moves, else 10: a frame is drawn only when it is due
            let drawn = 0;
            ctx.loop('MAIN', 60, guard('draw', async () => {
                const now_ = Date.now();
                if (!moved && !(S.vol && now_ < S.vol.until + 300) && now_ - drawn < 95) return;
                moved = false; drawn = now_;
                const cv = ctx.canvas(W, H), A = FS.area(cv), fullH = H + (cv.extra || 0);
                if (cv.chrome) G.frame(cv, ctx.theme(), ['Stremio'], 0, []);
                lastA = A;
                syncFull(); samePlace();
                // under the full view the page draws nothing: its layer stays clear, so the full view shows whichever of
                // the two the renderer puts in front
                if (S.page === 'player' && fv.shown()) {
                    lastTargets = fv.draw((rec, FH) => { ui2.drawPlayer(rec, { x: 96, y: 24, right: W - 40, bottom: FH - 20, w: W - 136, h: FH - 44, own: true }, FH); if (!pv || !pv.ready()) ui2.pointer(rec, P, rec.fv); });
                } else {
                    if (S.page === 'player') ui2.drawPlayer(cv, A, fullH); else ui2.draw(cv, A, fullH, consentHandlers);
                    lastTargets = (cv.targets || []).slice(); if (!pv || !pv.ready()) ui2.pointer(cv, P, lastTargets);
                }
                showPointer();              // (what is under it may have moved: another page, a scrolled list)
                await ui.image('MAIN_GFX', cv);
            }));
            log.info('started ' + VERSION + ', fonts ' + F_BOLD + '/' + F_MED + ', video while driving ' + (settings.get('motion') === true && consent.given() ? 'on (disclaimer accepted)' : 'off'));
        } catch (e) {
            log.error('start: ' + (e && e.stack || e));
        }
    },
});
