'use strict';
/**
 * Leaving Check (Car Hub, Dec 2026): after a drive, when you open and shut the driver's door with the engine off, it
 * looks at what is still open (doors, windows, sunroof, hood, trunk) and tells the homelab, which tells you.
 * Read-only: it only listens to the car. The logic is in leaving.js; this wires it to the car and draws the page.
 * Runs only inside Car Hub. Node 8 only. Every callback goes through guard().
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const FS = require('./kit/fullscreen');
const { Leaving } = require('./leaving');

const W = 1600, H = 520;
const DOORS = 'de.bmw.body.DoorsWindowsRoofMirrors', WINDOWS = 'de.bmw.body.doorsandwindows.WindowsRoofMaster';

mgu.run({
    async start(ctx) {
        const { ui, log, settings } = ctx;
        const guard = (name, fn) => function () {
            try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; }
        };
        // the homelab's address: car_event.json in this app's data folder, or the hub's (one file for the car's apps)
        const readConfig = () => {
            const dirs = [ctx.dataDir];
            if (path.basename(ctx.dataDir) === 'aref_leaving') dirs.push(path.dirname(ctx.dataDir));
            for (let i = 0; i < dirs.length; i++) {
                try {
                    const c = JSON.parse(fs.readFileSync(path.join(dirs[i], 'car_event.json'), 'utf8'));
                    if (c && typeof c.host === 'string' && /^[A-Za-z0-9.-]+$/.test(c.host) && typeof c.path === 'string' && c.path.charAt(0) === '/' && typeof c.key === 'string' && c.key) return c;
                } catch (e) { /* none here */ }
            }
            return null;
        };
        let net = null;
        try { net = require('./http').client(ctx.dataDir); } catch (e) { log.warn('no http: ' + e.message); }
        const request = (m, h, p, hd, b) => (net ? net.request(m, h, p, hd, b) : Promise.reject(new Error('no http')));
        const STATE = path.join(ctx.dataDir, 'leaving.json');
        const store = {
            load: () => { try { return JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) { return null; } },
            save: (o) => { fs.writeFile(STATE, JSON.stringify(o), () => {}); },       // (in the background: it can change while driving)
        };
        // a steady clock for every wait and sample: the head unit's own clock can jump by hours after a start
        const h0 = process.hrtime(), w0 = Date.now(), mono = () => { const d = process.hrtime(h0); return w0 + d[0] * 1000 + Math.round(d[1] / 1e6); };
        const wall = (t) => Date.now() - (mono() - t);
        const lv = new Leaving({ wall: wall, request: request, readConfig: readConfig, setting: (k) => settings.get(k), store: store, log: log });

        const watch = (iface, handlers) => ctx.signals.watch(iface, '1', handlers, log).then(
            (sub) => log.info('subscribed ' + iface.split('.').pop() + ': ' + (sub.available ? 'available' : 'not available') + (sub.error ? ' (' + sub.error + ')' : '')),
            (e) => log.warn('subscribe ' + iface + ': ' + (e && e.message || e)));
        const feed = (name) => guard(name, (v) => lv.ingest(name, v, mono()));
        watch(DOORS, { CentralLockingSystemAndPanelStatus: feed('central'), CentralLockingSystemAndPanelStatus2: feed('central2'), PositionSHD: feed('roof') });
        watch(WINDOWS, { statusWindowsRoofMasterDRD: feed('wDRD'), statusWindowsRoofMasterDVDR: feed('wDVDR'), statusWindowsRoofMasterPSD: feed('wPSD'), statusWindowsRoofMasterPSDR: feed('wPSDR') });
        const onState = (field) => guard('state', (v) => lv.condition(v));
        watch('de.bmw.infrastructure.VehicleCondition', { VehicleCondition: onState('VehicleCondition'), vehicleConditionNoCrc: onState('vehicleConditionNoCrc') });
        const car = new Car(ctx, ['speed', 'rpm'], { demo: false });
        setInterval(guard('tick', () => {
            const d = car.data(), now = mono();
            lv.feedCar({ speed: d.speed, rpm: d.rpm }, now);
            lv.tick(now).catch(() => {});
        }), 1000);

        /* ---------- the page (Apple's dark look, as Start Climate's) ---------- */
        try {
            const base = require('./kit/themes').theme('m_tricolour');
            const DARK = Object.assign({}, base, { name: 'CarPlay', bg: '#000000', panelTop: '#1c1c1e', panelBottom: '#1c1c1e', panelEdge: '#38383a',
                track: '#2c2c2e', tick: '#636366', text: '#ffffff', dim: '#98989f', accent: '#0a84ff', accent2: '#64d2ff', ok: '#30d158', warn: '#ff9f0a',
                crit: '#ff453a', sel: '#0a84ff', selText: '#ffffff', marker: '#0a84ff', glow: '#0a84ff40', stripes: ['#0a84ff'] });
            if (ctx.setTheme) ctx.setTheme(() => DARK);
        } catch (e) { /* the kit's own theme */ }
        FS.setup(ctx);
        const C = { bg: '#000000', tile: '#1c1c1e', tile2: '#2c2c2e', line: '#3a3a3c', text: '#ffffff', dim: '#98989f', faint: '#636366', open: '#ff9f0a', shut: '#30d158', blue: '#0a84ff' };
        const B = { font: 'bold', literal: true }, M = { font: 'label', literal: true };
        let pressedAt = {};
        const lit = (k) => Date.now() - (pressedAt[k] || 0) < 180;
        const press = (k, fn) => () => { pressedAt[k] = Date.now(); fn(); };
        const STATE_TEXT = { open: 'open', shut: 'shut', unknown: 'the car doesn\'t say' };
        const STATE_COLOR = { open: C.open, shut: C.shut, unknown: C.faint };
        const chipSwitch = (cv, x, y, on) => { cv.roundRect(x, y, 76, 44, 22, on ? C.shut : C.tile2); cv.circle(on ? x + 54 : x + 22, y + 22, 18, '#ffffff'); };
        const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
        const lastText = (s) => {
            if (!s.last) return 'No check yet';
            const L = s.last;
            if (L.result === 'nothing open') return clock(L.at) + ': nothing open' + (L.unknown ? ', ' + L.unknown + ' the car doesn\'t say' : '');
            return clock(L.at) + ': ' + L.open.length + ' open, ' + L.result;
        };
        ctx.loop('MAIN', 2, guard('main', async () => {
            const cv = ctx.canvas(W, H), A = FS.area(cv), s = lv.snapshot();
            cv.fillRect(0, 0, W, H + (cv.extra || 0), C.bg);
            const x0 = A.x + 16, w0 = A.w - 32, y0 = A.y + 8, gap = 16;
            cv.text('Leaving Check', x0, y0 + 40, 36, C.text, B);
            const status = !s.on ? 'Off' : s.linked ? 'Linked to your homelab' : 'Not linked';
            const sw = cv.textWidth(status, 24, M);
            cv.circle(x0 + w0 - sw - 22, y0 + 32, 7, !s.on ? C.faint : s.linked ? C.shut : C.open);
            cv.text(status, x0 + w0, y0 + 40, 24, C.dim, Object.assign({ align: 'right' }, M));
            // three cards: doors, windows, the rest; each row: what it is, and what the car says
            const ty = y0 + 70, th = 250, cw = Math.round((w0 - 2 * gap) / 3);
            [['doors', 'Doors'], ['windows', 'Windows'], ['other', 'Sunroof, hood, trunk']].forEach((g, i) => {
                const x = x0 + i * (cw + gap);
                cv.roundRect(x, ty, cw, th, 26, C.tile);
                cv.text(g[1], x + 26, ty + 44, 24, C.dim, M);
                s.rows.filter((r) => r.group === g[0]).slice(0, 4).forEach((r, j) => {
                    const y = ty + 62 + j * 46;
                    cv.circle(x + 36, y + 20, 8, STATE_COLOR[r.state]);
                    cv.text(r.label, x + 58, y + 29, 26, r.state === 'unknown' ? C.dim : C.text, B);
                    cv.text(STATE_TEXT[r.state], x + cw - 24, y + 28, 20, STATE_COLOR[r.state], Object.assign({ align: 'right' }, M));
                });
            });
            // row 2: the two settings and the last check
            const ry = ty + th + gap, rh = 96, hw = Math.round((w0 - 2 * gap) / 4);
            const tile = (k, x, w, title, sub, on) => {
                cv.roundRect(x, ry, w, rh, 26, lit(k) ? C.tile2 : C.tile);
                cv.text(title, x + 24, ry + 42, 24, C.text, B);
                cv.text(sub, x + 24, ry + 74, 18, C.dim, M);
                chipSwitch(cv, x + w - 100, ry + 26, on);
                FS.button(cv, k, x, ry, w, rh, press(k, () => settings.set(k === 'on' ? 'on' : 'skipRoof', !(k === 'on' ? s.on : s.skipRoof))), { r: 26, slop: 6 });
            };
            tile('on', x0, hw, 'Leaving check', s.on ? 'On' : 'Off', s.on);
            tile('skipRoof', x0 + hw + gap, hw, 'Ignore the sunroof', s.skipRoof ? 'Not counted' : 'Counted', s.skipRoof);
            const lx = x0 + 2 * (hw + gap), lw = w0 - 2 * (hw + gap);
            cv.roundRect(lx, ry, lw, rh, 26, C.tile);
            cv.text('Last check', lx + 24, ry + 42, 24, C.text, B);
            let lt = lastText(s);
            while (lt.length > 1 && cv.textWidth(lt, 20, M) > lw - 48) lt = lt.slice(0, -1);
            cv.text(lt, lx + 24, ry + 74, 20, C.dim, M);
            await ui.image('MAIN_GFX', cv);
        }));
        log.info('started');
    },
});
