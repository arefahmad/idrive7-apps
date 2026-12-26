'use strict';
/**
 * Drive Replay (Car Hub, Dec 2026): records a drive (position, speed, g) and posts it to the homelab after parking.
 * The logic is in replay.js; this wires it to the car and draws the page. Runs only inside Car Hub. Node 8 only.
 * Location is private: it is never logged and never sent anywhere but the host in car_event.json.
 */
const fs = require('fs');
const path = require('path');
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const FS = require('./kit/fullscreen');
const { Replay } = require('./replay');

const W = 1600, H = 520;
const POSITIONING = 'de.bmw.infotainment.navigation.positioning.Positioning';

mgu.run({
    async start(ctx) {
        const { ui, log, settings } = ctx;
        const guard = (name, fn) => function () {
            try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; }
        };
        const readConfig = () => {
            const dirs = [ctx.dataDir];
            if (path.basename(ctx.dataDir) === 'aref_replay') dirs.push(path.dirname(ctx.dataDir));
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
        // a steady clock for every wait and sample: the head unit's own clock can jump by hours after a start
        const h0 = process.hrtime(), w0 = Date.now(), mono = () => { const d = process.hrtime(h0); return w0 + d[0] * 1000 + Math.round(d[1] / 1e6); };
        const wall = (t) => Date.now() - (mono() - t);
        const rp = new Replay({ wall: wall, dataDir: ctx.dataDir, request: request, readConfig: readConfig, online: () => !net || net.online(), setting: (k) => settings.get(k), log: log });
        await rp.init().catch((e) => log.warn('init: ' + (e && e.message || e)));

        // the position: Positioning.currentLocation (a CurrentLocation: latitude and longitude as doubles); read again every 5 s
        // in case the car only notifies on a change
        ctx.signals.watch(POSITIONING, 'Main_Instance', { currentLocation: guard('position', (v) => rp.position(v, mono())) }, log, { pollMs: 5000 }).then(
            (sub) => log.info('subscribed position: ' + (sub.available ? 'available' : 'not available') + (sub.error ? ' (' + sub.error + ')' : '')),
            (e) => log.warn('subscribe position: ' + (e && e.message || e)));
        const car = new Car(ctx, ['speed', 'rpm', 'accel'], { demo: false });
        setInterval(guard('tick', () => {
            const d = car.data(), now = mono();
            rp.feedCar(d);
            rp.tick(now).catch((e) => log.warn('tick: ' + (e && e.message || e)));
        }), 1000);
        ctx.onShutdown(guard('shutdown', () => { rp.shutdown(mono()); }));

        /* ---------- the page ---------- */
        try {
            const base = require('./kit/themes').theme('m_tricolour');
            const DARK = Object.assign({}, base, { name: 'CarPlay', bg: '#000000', panelTop: '#1c1c1e', panelBottom: '#1c1c1e', panelEdge: '#38383a',
                track: '#2c2c2e', tick: '#636366', text: '#ffffff', dim: '#98989f', accent: '#0a84ff', accent2: '#64d2ff', ok: '#30d158', warn: '#ff9f0a',
                crit: '#ff453a', sel: '#0a84ff', selText: '#ffffff', marker: '#0a84ff', glow: '#0a84ff40', stripes: ['#0a84ff'] });
            if (ctx.setTheme) ctx.setTheme(() => DARK);
        } catch (e) { /* the kit's own theme */ }
        FS.setup(ctx);
        const C = { bg: '#000000', tile: '#1c1c1e', tile2: '#2c2c2e', line: '#3a3a3c', text: '#ffffff', dim: '#98989f', faint: '#636366', warn: '#ff9f0a', ok: '#30d158', red: '#ff453a', blue: '#0a84ff' };
        const B = { font: 'bold', literal: true }, M = { font: 'label', literal: true };
        let pressedAt = {}, armedUntil = 0, toast = null;
        const lit = (k) => Date.now() - (pressedAt[k] || 0) < 180;
        const press = (k, fn) => () => { pressedAt[k] = Date.now(); fn(); };
        const chipSwitch = (cv, x, y, on) => { cv.roundRect(x, y, 76, 44, 22, on ? C.ok : C.tile2); cv.circle(on ? x + 54 : x + 22, y + 22, 18, '#ffffff'); };
        const mi = () => (settings.get('units') || 'mi') !== 'km';
        const dist = (km) => (mi() ? (km * 0.621371).toFixed(1) + ' mi' : km.toFixed(1) + ' km');
        const spd = (k) => (mi() ? Math.round(k * 0.621371) + ' mph' : Math.round(k) + ' km/h');
        const when = (a, b) => {
            const d = new Date(a), t = (x) => new Date(x).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
            return d.toLocaleDateString([], { month: 'short', day: 'numeric' }) + ', ' + t(a) + ' to ' + t(b);
        };
        ctx.loop('MAIN', 2, guard('main', async () => {
            const cv = ctx.canvas(W, H), A = FS.area(cv), s = rp.snapshot();
            cv.fillRect(0, 0, W, H + (cv.extra || 0), C.bg);
            const x0 = A.x + 16, w0 = A.w - 32, y0 = A.y + 8, gap = 16;
            cv.text('Drive Replay', x0, y0 + 40, 36, C.text, B);
            const status = !s.linked ? 'Not linked' : s.driving ? 'Recording this drive' : s.recording ? 'Ready' : 'Recording is off';
            const sw = cv.textWidth(status, 24, M);
            cv.circle(x0 + w0 - sw - 22, y0 + 32, 7, !s.linked ? C.warn : s.driving ? C.red : s.recording ? C.ok : C.faint);
            cv.text(status, x0 + w0, y0 + 40, 24, C.dim, Object.assign({ align: 'right' }, M));
            // the last drive
            const ty = y0 + 70, th = 250;
            cv.roundRect(x0, ty, w0, th, 26, C.tile);
            const L = s.last;
            cv.text(s.driving ? 'This drive' : 'Last drive', x0 + 30, ty + 48, 24, C.dim, M);
            if (s.driving) {
                cv.text(s.points + ' points so far', x0 + 30, ty + 130, 56, C.text, B);
                cv.text('It is kept and sent after you park.', x0 + 30, ty + 190, 26, C.dim, M);
            } else if (L) {
                cv.text(when(L.start, L.end), x0 + 30, ty + 100, 38, C.text, B);
                const cells = [['Distance', dist(L.km)], ['Top speed', spd(L.top)], ['Points', String(L.n)], ['Sent', L.sent ? 'Yes' : 'Waiting']];
                const cw = Math.round((w0 - 60) / cells.length);
                cells.forEach((c, i) => {
                    cv.text(c[0], x0 + 30 + i * cw, ty + 160, 22, C.dim, M);
                    cv.text(c[1], x0 + 30 + i * cw, ty + 208, 40, c[0] === 'Sent' && !L.sent ? C.warn : C.text, B);
                });
            } else cv.text('No drive recorded yet', x0 + 30, ty + 130, 40, C.faint, B);
            // row 2: the switch, delete, and what is waiting
            const ry = ty + th + gap, rh = 96, hw = Math.round((w0 - 2 * gap) / 3);
            const on = s.recording;
            cv.roundRect(x0, ry, hw, rh, 26, lit('rec') ? C.tile2 : C.tile);
            cv.text('Record drives', x0 + 24, ry + 42, 26, C.text, B);
            cv.text(on ? 'On' : 'Off', x0 + 24, ry + 74, 20, C.dim, M);
            chipSwitch(cv, x0 + hw - 100, ry + 26, on);
            FS.button(cv, 'rec', x0, ry, hw, rh, press('rec', () => settings.set('record', !on)), { r: 26, slop: 6 });
            const armed = Date.now() < armedUntil, dx = x0 + hw + gap;
            cv.roundRect(dx, ry, hw, rh, 26, armed ? C.red : lit('del') ? C.tile2 : C.tile);
            cv.text(armed ? 'Tap again to delete' : 'Delete unsent drives', dx + 24, ry + 42, 26, C.text, B);
            cv.text(s.waiting + ' waiting', dx + 24, ry + 74, 20, armed ? C.text : C.dim, M);
            FS.button(cv, 'del', dx, ry, hw, rh, press('del', () => {
                if (!armed) { armedUntil = Date.now() + 4000; return; }
                armedUntil = 0; const n = rp.deleteUnsent(); toast = { text: n + (n === 1 ? ' drive' : ' drives') + ' deleted', until: Date.now() + 5000 };
            }), { r: 26, slop: 6 });
            const nx = dx + hw + gap, nw = w0 - 2 * (hw + gap);
            cv.roundRect(nx, ry, nw, rh, 26, C.tile);
            cv.text(s.linked ? 'Sent after you park' : 'Not linked', nx + 24, ry + 42, 24, C.text, B);
            let note = s.linked ? 'Over your phone\'s hotspot, when it is there' : 'Put car_event.json in the data folder';
            while (note.length > 1 && cv.textWidth(note, 18, M) > nw - 48) note = note.slice(0, -1);
            cv.text(note, nx + 24, ry + 74, 18, C.dim, M);
            if (toast && Date.now() < toast.until) cv.text(toast.text, x0 + w0 / 2, ry + rh + 44, 24, C.ok, Object.assign({ align: 'center' }, M));
            await ui.image('MAIN_GFX', cv);
        }));
        log.info('started');
    },
});
