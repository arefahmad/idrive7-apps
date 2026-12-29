'use strict';
/**
 * Car Hub - Aref's background car apps in one process (Dec 2026): ETA Bar, HUD, Start Climate, Car Watch and Cabin
 * Light each cost the head unit ~60 MB running on their own (Node and BMW's SDK). Here they run together
 * (kit/runtime/hub.js), each with its own settings, data folder and log lines. The page shows them as tiles; a tap
 * (or the knob) opens one, the "Car Hub" pill at the top left comes back.
 */
const mgu = require('./kit/mgu');
const hub = require('./kit/hub');
const FS = require('./kit/fullscreen');
const G = require('./kit/gauges');

const W = 1600, H = 520;
const APPS = [
    { id: 'aref_eta', title: 'ETA Bar', note: 'Arrival time and music on the cluster', hue: [255, 106, 0] },
    { id: 'aref_hud', title: 'HUD', note: 'Warm-up rev limit, Store and network', hue: [48, 209, 88] },
    { id: 'aref_startclimate', title: 'Start Climate', note: 'Warm cabin and seats at a remote start', hue: [10, 132, 255] },
    { id: 'aref_carwatch', title: 'Car Watch', note: 'Misfires, faults and drives', hue: [255, 214, 10] },
    { id: 'aref_ambient', title: 'Cabin Light', note: 'Ambient light colours and music', hue: [191, 90, 242] },
    { id: 'aref_leaving', title: 'Leaving Check', note: 'What you left open, on your phone', hue: [255, 69, 58] },
    { id: 'aref_replay', title: 'Drive Replay', note: 'Your drives as a map at home', hue: [100, 210, 255] },
    { id: 'aref_touchpad', title: 'Touchpad', note: 'Test: swipe on the knob in CarPlay', hue: [94, 92, 230] },
];
const WHITE = '#ffffff', DIM = '#ffffff99';
const B = { font: 'bold' }, M = { font: 'label' };

mgu.run({
    async start(ctx) {
        // Apple's dark look, as the apps' own pages
        try {
            const base = require('./kit/themes').theme('m_tricolour');
            const CARPLAY = Object.assign({}, base, { name: 'CarPlay', bg: '#000000', panelTop: '#1c1c1e', panelBottom: '#1c1c1e', panelEdge: '#38383a',
                track: '#2c2c2e', tick: '#636366', text: '#ffffff', dim: '#98989f', accent: '#0a84ff', accent2: '#64d2ff', ok: '#30d158', warn: '#ff9f0a',
                crit: '#ff453a', sel: '#0a84ff', selText: '#ffffff', marker: '#0a84ff', glow: '#0a84ff40', stripes: ['#0a84ff'] });
            if (ctx.setTheme) ctx.setTheme(() => CARPLAY);
        } catch (e) { /* the kit's own theme */ }
        FS.setup(ctx);
        const present = APPS.filter((a) => { try { require('fs').accessSync(require('path').join(__dirname, a.id, 'main.js')); return true; } catch (e) { return false; } });
        let api = null;
        const tiles = (A) => {
            const n = present.length, cols = n <= 3 ? n : n <= 6 ? 3 : 4, rows = Math.ceil(n / cols), gap = 22;
            const tw = (A.w - gap * (cols - 1)) / cols, th = Math.min(170, (A.h - 70 - gap * (rows - 1)) / rows);
            return present.map((a, i) => ({ a: a, x: A.x + (i % cols) * (tw + gap), y: A.y + 70 + Math.floor(i / cols) * (th + gap), w: tw, h: th }));
        };
        const drawHome = (cv, mods, now, open) => {
            const A = FS.area(cv);
            cv.clear('#000000');
            cv.text('Car Hub', A.x + 4, A.y + 40, 40, WHITE, B);
            tiles(A).forEach((t) => {
                const m = mods.find((x) => x.id === t.a.id), c = t.a.hue;
                cv.roundRect(t.x, t.y, t.w, t.h, 22, '#1c1c1e');
                cv.roundRect(t.x + 22, t.y + 24, 52, 52, 14, G.withAlpha('#' + c.map((v) => ('0' + v.toString(16)).slice(-2)).join(''), 0.9));
                cv.text(t.a.title, t.x + 92, t.y + 60, t.w < 420 ? 28 : 30, WHITE, B);
                cv.text(t.a.note, t.x + 22, t.y + 112, t.w < 420 ? 18 : 20, DIM, M);
                const st = !m ? 'not installed' : m.error ? 'stopped: ' + String(m.error).slice(0, 48) : m.started ? 'running' : 'starting';
                cv.circle(t.x + 30, t.y + t.h - 28, 6, m && m.started && !m.error ? '#30d158' : m && m.error ? '#ff453a' : '#ff9f0a');
                cv.text(st, t.x + 44, t.y + t.h - 21, 18, DIM, M);
                if (m) FS.button(cv, 'tile_' + t.a.id, t.x, t.y, t.w, t.h, () => { open(m); return null; }, { r: 22 });
            });
        };
        // over an open app's page: the way back (touch and knob)
        const drawBack = (cv, r, active) => {
            if (!active) return;
            cv.roundRect(r.x, r.y, r.w, r.h, r.h / 2, '#2c2c2ecc');
            cv.text('Car Hub', r.x + r.w / 2 + 8, r.y + 28, 20, WHITE, Object.assign({ align: 'center' }, B));
            cv.text('<', r.x + 18, r.y + 29, 22, WHITE, B);
            FS.button(cv, 'hub_back', r.x, r.y, r.w, r.h, () => { if (api) api.open(null); return null; }, { r: r.h / 2 });
            // beside it, the open app's Settings (Dec 9, Aref: no way into Cabin Light's settings: BMW's bar, which has
            // the Settings button, is hidden on the hub's full-screen page). ETA Bar has its own button on its page.
            if (active.id === 'aref_eta') return;
            const s = { x: r.x + r.w + 10, y: r.y, w: 130, h: r.h };
            cv.roundRect(s.x, s.y, s.w, s.h, s.h / 2, '#2c2c2ecc');
            cv.text('Settings', s.x + s.w / 2, s.y + 28, 20, WHITE, Object.assign({ align: 'center' }, B));
            FS.button(cv, 'hub_settings', s.x, s.y, s.w, s.h, () => {
                try { const b = ctx.ui && ctx.ui.rhmi && ctx.ui.rhmi.getByName('BTN_SETTINGS'); if (b && b.emit) b.emit('action', {}); } catch (e) { /* none */ }
                return null;
            }, { r: s.h / 2 });
        };
        // (not awaited: the hub tells BMW it's ready at once and its apps start in the background, Dec 14: waiting
        // for all five held BMW's 'loading' 9.5 s while the head unit booted, and MainApp restarted the hub)
        const started = hub.start(ctx, present, { drawHome: drawHome, drawBack: drawBack, w: W, h: H, widgetFor: 'aref_eta',
            tileAt: (mods, x, y) => { const t = tiles(FS.area(ctx.canvas(W, H))).find((q) => x >= q.x && x <= q.x + q.w && y >= q.y && y <= q.y + q.h); return t ? mods.find((m) => m.id === t.a.id) : null; } });
        started.then((a) => { api = a; }, (e) => ctx.log.error('hub start', e));
        ctx.hubStarted = started;          // (tools/hub_test.js waits on it)
        return api;
    },
});
