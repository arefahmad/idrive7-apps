'use strict';
/**
 * HUD - Aref's head-up display in one app (in place of four: woodr's HUD, Warm-Up HUD, Dev HUD and Launch, whose
 * ideas these are; this is its own code). On cluster-render's 'hud' target, one image layer inside the part of the
 * HUD that is clear of BMW's content:
 *   - engine running and the oil below "warm": "Warming up", the oil temperature, and a rev bar whose limit marker
 *     climbs from the cold redline to the warm one as the oil warms; then "Warmed up" for 4 s, once a drive
 *   - stopped (or always, or only in Park: a setting): the Store's install in progress, the network, the battery
 * Settings come back after a reinstall (kit: settings.restore.json from the homelab). Read-only: no requests to any
 * control unit, the Store's socket read only.
 */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const CR = require('./kit/cluster_render');
const D = require('./draw');
const path = require('path');
const FS = require('./kit/fullscreen');
const REC = require('./kit/record');
const { Store } = require('./store');

const SLOT = { x: 220, y: 185 };        // the HUD's clear part (800 x 480 target), as measured by woodr on this car
const READY_MS = 4000, TICK_MS = 250, RPM_STEP = 250, STOP_MS = 1500;   // stopped this long: the info shows
const SLIDE_MS = 450, FRAME_MS = 70;    // the warm-up and the info making room for each other

mgu.run({
    async start(ctx) {
        const { ui, settings, log } = ctx;
        // Apple's dark look (as ETA Bar's): the kit paints the back column and the HMI's own picture in this black
        try {
            const base = require('./kit/themes').theme('m_tricolour');
            const DARK = Object.assign({}, base, { name: 'CarPlay', bg: '#000000', panelTop: '#1c1c1e', panelBottom: '#1c1c1e', panelEdge: '#38383a',
                track: '#2c2c2e', tick: '#636366', text: '#ffffff', dim: '#98989f', accent: '#0a84ff', accent2: '#64d2ff', ok: '#30d158', warn: '#ff9f0a',
                crit: '#ff453a', sel: '#0a84ff', selText: '#ffffff', marker: '#0a84ff', glow: '#0a84ff40', stripes: ['#0a84ff'] });
            if (ctx.setTheme) ctx.setTheme(() => DARK);
        } catch (e) { /* the kit's own theme */ }
        const guard = (name, fn) => function () { try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; } };
        const car = new Car(ctx, ['rpm', 'temps', 'speed', 'gear'], { demo: false });
        const store = new Store(log); store.start();
        let battery = null;
        ctx.signals.watch('de.bmw.infotainment.vehicle.CDS', '1', {
            statusBattery2: (v) => { const c = v && v.conditionBatteryChargingCondition; if (typeof c === 'number' && c >= 0 && c <= 100) battery = c; },
        }, log).catch((e) => log.warn('battery: ' + e.message));

        // the HUD layer
        let cr = null, ref = null, shownKey = null, visible = false, lastDraw = 0, lastPic = null, lastView = null;
        let sideRef = null, sideKey = null, sideVisible = false, others = '';
        let barRef = null, barShown = false, barRectKey = '', barCol = '', barFill = -1, barLim = -1;
        // a rounded bar from 0 to u_fill of its width, in u_col (u_px: its size in pixels, for the round ends)
        // the layer is the bar with u_pad px above and below for the limit's tick (white, 4 px, over the fill, at u_lim)
        const BAR_FS = 'precision mediump float;uniform float u_fill;uniform float u_lim;uniform float u_pad;uniform vec3 u_col;uniform vec2 u_px;varying vec2 v_uv;' +
            'void main(){vec2 p=v_uv*u_px;float h=u_px.y-2.0*u_pad;float r=h*0.5;float w=max(h,u_fill*u_px.x);float cx=clamp(p.x,r,w-r);' +
            'float d=length(vec2(p.x-cx,p.y-u_pad-r))-r;float a=clamp(0.5-d,0.0,1.0)*step(0.001,u_fill);' +
            'float lx=u_lim*u_px.x;float t=clamp(2.5-abs(p.x-lx),0.0,1.0);' +
            'vec3 c=mix(u_col,vec3(1.0),t);gl_FragColor=vec4(c,max(a,t));}';
        const c = CR.loadClient();
        if (c.error) log.warn('hud: ' + c.text);
        else {
            cr = new c.ClusterRender('aref_hud', c.sock);
            cr.on('ready', () => { log.info('hud: connected'); shownKey = null; });
            cr.on('refused', (op, r, why) => { log.warn('hud: refused ' + op + ': ' + why); if (barRef && r === barRef) { barRef = null; log.warn('hud: no shader rev bar: the picture draws it'); } });
            ref = cr.image({ target: 'hud', klass: 'overlay', z: 3, x: SLOT.x, y: SLOT.y, w: D.W, h: D.H, iw: D.W, ih: D.H, sampling: 'bilinear', fps: 15, visible: false });
            // the small column beside the map (Maps on cluster on the HUD in Sport): the right edge, clear of a map
            // up to 78 % of the HUD's width (it ends at x ~712)
            sideRef = cr.image({ target: 'hud', klass: 'overlay', z: 3, x: 800 - D.SW - 4, y: 90, w: D.SW, h: D.SH, iw: D.SW, ih: D.SH, sampling: 'bilinear', fps: 4, visible: false });
            // the rev bar's fill: a shader the HUD draws itself from one number (Dec 20, Aref: the rpm lagged a lot on a
            // pull; the whole picture went at most 4 times a second, the rpm in 250 steps). Moved 25 times a second, the
            // picture under it only redrawn when its words change. No shader layer (an older Cluster Render): as before
            try { barRef = cr.effect && cr.effect({ target: 'hud', klass: 'overlay', z: 4, x: SLOT.x + 20, y: SLOT.y + 78, w: D.W - 40, h: 16, fs: BAR_FS, visible: false }); } catch (e) { barRef = null; }
            if (barRef) { cr.uniform(barRef, 'u_fill', [0]); cr.uniform(barRef, 'u_lim', [0.6]); cr.uniform(barRef, 'u_pad', [8]); cr.uniform(barRef, 'u_col', [0.13, 0.77, 0.37]); cr.uniform(barRef, 'u_px', [D.W - 40, 32]); }
            cr.on('status', (text) => {
                const apps = {};
                String(text || '').split('\n').forEach((line) => {
                    const m = /^layer \d+ \w+ of (\S+) on hud, \w+ z -?\d+: (\w+)/.exec(line);
                    if (m && !/^aref_(hud|carlyrics)/.test(m[1]) && m[2] !== 'hidden') apps[m[1].replace(/_\d+$/, '')] = true;
                });
                const o = Object.keys(apps).sort().join(', ');
                if (o !== others) { others = o; log.info('hud: ' + (o ? 'another app on the HUD (' + o + '): the small column' : 'the HUD is ours again')); }
            });
            setInterval(() => { try { cr.status(); } catch (e) { /* next */ } }, 1000);
            cr.connect();
        }

        // this drive's warm-up: 'cold' while warming, 'ready' (until READY_MS), 'done'
        let phase = null, readyAt = 0, previewUntil = 0, stillSince = 0;
        const oilHist = [];
        const num = (k, d) => Number(settings.get(k)) || d;
        const temp = (cDeg) => (settings.get('units') === 'C' ? Math.round(cDeg) + ' C' : Math.round(cDeg * 9 / 5 + 32) + ' F');

        function view(now) {
            const d = car.data(), rpm = d.rpm || 0, oil = d.oil;
            const running = rpm > 300;
            if (!running && phase === 'done' && (d.speed || 0) < 1) phase = null;            // a new start warms up again
            const warmAt = num('warm_oil', 80);
            if (settings.get('warmup') !== false && running && typeof oil === 'number') {
                if (oil < warmAt && phase !== 'done') phase = 'cold';
                else if (oil >= warmAt && phase === 'cold') { phase = 'ready'; readyAt = now; log.info('hud: warmed up (oil ' + Math.round(oil) + ' C)'); }
            }
            if (phase === 'ready' && now - readyAt > READY_MS) phase = 'done';
            let top = null;
            if (phase === 'cold') {
                const cold = num('cold_redline', 4500), red = num('redline', 7000);
                const f = Math.max(0, Math.min(1, (oil - 40) / Math.max(1, warmAt - 40)));
                const limit = Math.round((cold + (red - cold) * f) / 100) * 100;
                const r = Math.round(rpm / RPM_STEP) * RPM_STEP;
                // how far along: 40 C = 0 %, the warm mark = 100 %; time left from the last 2 minutes' rise
                const pct = Math.max(0, Math.min(99, Math.round(f * 100)));
                oilHist.push([now, oil]); while (oilHist.length && now - oilHist[0][0] > 120000) oilHist.shift();
                let eta = '';
                if (oilHist.length > 5 && now - oilHist[0][0] > 30000) {
                    const perMin = (oil - oilHist[0][1]) / ((now - oilHist[0][0]) / 60000);
                    if (perMin > 0.2) { const m = Math.ceil((warmAt - oil) / perMin); eta = m <= 1 ? 'under 1 min' : 'about ' + m + ' min'; }
                }
                top = { kind: 'warm', rpm: barRef ? rpm : r, limit: limit, redline: red, oilText: 'Oil ' + temp(oil), pct: pct, eta: eta, noFill: !!barRef,
                    key: 'w' + (barRef ? '' : r) + '|' + limit + '|' + Math.round(oil) + '|' + pct + '|' + eta };
            } else if (phase === 'ready') top = { kind: 'ready', key: 'ready' };
            // Settings > Show the Store, network and battery: when stopped (speed ~0 for STOP_MS: red lights too), only
            // in Park, always, or never. It shows together with the warm-up: the two make room for each other.
            const when = settings.get('info_when') || 'stopped', still = (d.speed || 0) < 1.5;
            if (!still) stillSince = 0; else if (!stillSince) stillSince = now;
            const show = when === 'always' || (when === 'stopped' && still && now - stillSince > STOP_MS) || (when === 'park' && d.stage === 'P' && still);
            let rows = null;
            if (show || now < previewUntil) {
                rows = []; const job = store.job(), n = store.net();
                // the app the Store is working on by name, and what it's doing (Dec 8, Aref: say exactly what's downloading)
                if (job) rows.push({ label: job.title, text: job.verb + (job.f !== null ? ' ' + Math.round(job.f * 100) + '%' : ''), short: job.f !== null ? Math.round(job.f * 100) + '%' : job.verb, f: job.f, tone: 'ok', wide: true });
                rows.push(n ? { label: n.kind === 'wifi' ? 'Wi-Fi' : 'Network', text: n.online ? (n.name || 'online') : 'offline', f: null, tone: n.online ? 'ok' : 'off' }
                    : { label: 'Network', text: 'unknown', f: null, tone: 'off' });
                if (battery !== null) rows.push({ label: 'Battery', text: battery + '%', f: battery / 100, tone: battery < 30 ? 'warn' : 'ok' });
            }
            if (!top && !rows) return null;
            return { top: top, rows: rows, key: (top ? top.key : '-') + '|' + (rows ? JSON.stringify(rows) : '-') };
        }

        // the two parts making room for each other: mix eases to 1 while both show, back to 0 when one goes (SLIDE_MS)
        let mix = 0, mixAt = 0, lastTop = null, lastRows = null;
        function step(now, v) {
            const want = v.top && v.rows ? 1 : 0, dt = mixAt ? now - mixAt : 0;
            mixAt = now;
            if (mix !== want) mix = want > mix ? Math.min(want, mix + dt / SLIDE_MS) : Math.max(want, mix - dt / SLIDE_MS);
            // the part leaving stays drawn while the other slides back to full size
            if (v.top) lastTop = v.top; if (v.rows) lastRows = v.rows;
            const top = v.top || (mix > 0 ? lastTop : null), rows = v.rows || (mix > 0 ? lastRows : null);
            return { top: top, rows: rows, mix: mix, moving: mix !== want, key: v.key + '|' + mix.toFixed(2) };
        }

        setInterval(guard('hud', () => {
            if (!cr || !ref) return;
            const now = Date.now(), v0 = view(now);
            if (!v0) { if (visible) { visible = false; cr.set(ref, { visible: false }); shownKey = null; } if (sideVisible) { sideVisible = false; cr.set(sideRef, { visible: false }); sideKey = null; } mix = 0; mixAt = 0; return; }
            const v = step(now, v0);
            lastView = v;
            // another app on the HUD (the map in Sport): it comes first; ours goes to the small column beside it
            if (others && sideRef) {
                if (visible) { visible = false; cr.set(ref, { visible: false }); shownKey = null; }
                const sk = 's' + v.key;
                if (sk !== sideKey && now - lastDraw >= TICK_MS) {
                    lastDraw = now;
                    const d = D.side(v).d;
                    try { cr.pixels(sideRef, null, Buffer.from(d.buffer, d.byteOffset, d.length)); sideKey = sk; } catch (e) { log.warn('hud: side picture not sent: ' + e.message); return; }
                }
                if (!sideVisible && sideKey === sk) { sideVisible = true; cr.set(sideRef, { visible: true }); }
                return;
            }
            if (sideVisible) { sideVisible = false; cr.set(sideRef, { visible: false }); sideKey = null; }
            // while sliding: every tick (~14 fps); otherwise at most every TICK_MS
            if (v.key !== shownKey && (v.moving || now - lastDraw >= TICK_MS)) {
                lastDraw = now;
                // the renderer takes a Buffer (0.1/0.2 passed the canvas' Uint8Array: "px.copy is not a function", and
                // the layer then showed whatever its memory held: the glitches on Nov 30)
                const d = D.frame(v).d;
                lastPic = { d: d, key: v.key };
                try { cr.pixels(ref, null, Buffer.from(d.buffer, d.byteOffset, d.length)); shownKey = v.key; }
                catch (e) { log.warn('hud: picture not sent: ' + e.message); return; }
            }
            // shown only with a picture of what it should show sent: never an empty or stale layer
            if (!visible && shownKey === v.key) { visible = true; cr.set(ref, { visible: true }); }
        }), FRAME_MS);

        // the shader rev bar: where the picture's bar is (it moves while the two parts make room), its length and colour
        setInterval(guard('rev bar', () => {
            if (!cr || !barRef) return;
            const v = lastView, top = v && v.top;
            const on = !!(visible && !others && top && top.kind === 'warm' && top.noFill);
            if (!on) { if (barShown) { barShown = false; cr.set(barRef, { visible: false }); } return; }
            const b = D.barRect(v.mix || 0), pad = Math.round(b.tk), rk = [b.x, b.y, b.w, b.h, pad].map(Math.round).join(',');
            if (rk !== barRectKey) {
                barRectKey = rk;
                cr.set(barRef, { x: SLOT.x + Math.round(b.x), y: SLOT.y + Math.round(b.y) - pad, w: Math.round(b.w), h: Math.round(b.h) + 2 * pad });
                cr.uniform(barRef, 'u_px', [Math.round(b.w), Math.round(b.h) + 2 * pad]); cr.uniform(barRef, 'u_pad', [pad]);
            }
            const lim = Math.max(0, Math.min(1, top.limit / Math.max(top.redline, 1000)));
            if (lim !== barLim) { barLim = lim; cr.uniform(barRef, 'u_lim', [lim]); }
            const rpm = car.data().rpm || 0, max = Math.max(top.redline, 1000), f = Math.max(0, Math.min(1, rpm / max));
            if (Math.abs(f - barFill) > 0.0005) { barFill = f; cr.uniform(barRef, 'u_fill', [f]); }
            const col = D.barColour(rpm, top.limit);
            if (col !== barCol) { barCol = col; const n = (i) => parseInt(col.slice(1 + i * 2, 3 + i * 2), 16) / 255; cr.uniform(barRef, 'u_col', [n(0), n(1), n(2)]); }
            if (!barShown) { barShown = true; cr.set(barRef, { visible: true }); }
        }), 40);

        ui.onClick('BTN_PREVIEW', guard('preview', () => { previewUntil = Date.now() + 10000; }));

        /* ---------- the app's screen: what the HUD shows now, the car's numbers, and the settings by touch ---------- */
        const fs2 = require('fs'), pack = require('./kit/pack'), fonts = require('./kit/fonts');
        const F = { bold: 'bold', med: 'label' };
        try {
            const dirs = [path.join(__dirname, 'fonts'), path.join(__dirname, 'data', 'fonts')];
            const src = pack.open(dirs.find((d) => fs2.existsSync(d + '.pack') || fs2.existsSync(d)) || dirs[0]);
            if (fonts.register('hu_bold', src.json('cl_bold.json'))) F.bold = 'hu_bold';
            if (fonts.register('hu_med', src.json('cl_med.json'))) F.med = 'hu_med';
            D.setFonts(F.bold, F.med);
        } catch (e) { log.warn('fonts: ' + e.message); }
        FS.setup(ctx);
        const C = { bg: '#000000', tile: '#1c1c1e', tile2: '#2c2c2e', line: '#3a3a3c', text: '#ffffff', dim: '#98989f', faint: '#636366',
            green: '#30d158', amber: '#ff9f0a', blue: '#0a84ff', red: '#ff453a' };
        const B = { font: F.bold, literal: true }, M = { font: F.med, literal: true };
        const PREVIEW_ID = 71;
        let picVer = null, pressedAt = {};
        const press = (k, fn) => () => { pressedAt[k] = Date.now(); fn(); };
        const lit = (k) => Date.now() - (pressedAt[k] || 0) < 180;
        const sample = [{ label: 'Cluster renderer', text: 'Downloading 45%', short: '45%', f: 0.45, tone: 'ok', wide: true }, { label: 'Wi-Fi', text: 'Your hotspot', f: null, tone: 'ok' }, { label: 'Battery', text: '82%', f: 0.82, tone: 'ok' }];
        function tile(cv, key, x, y, w, h, run) {
            cv.roundRect(x, y, w, h, 26, lit(key) ? C.tile2 : C.tile);
            if (run) FS.button(cv, key, x, y, w, h, press(key, run), { r: 26, slop: 6 });
        }
        function sw(cv, x, y, on) { cv.roundRect(x, y, 76, 44, 22, on ? C.green : C.tile2); cv.circle(on ? x + 54 : x + 22, y + 22, 18, '#ffffff'); }
        function stat(cv, x, y, w, h, label, value, tone, f) {
            tile(cv, 'st' + label, x, y, w, h, null);
            cv.text(label, x + 22, y + 38, 22, C.dim, M);
            cv.text(value, x + 22, y + h - 24, 30, tone || C.text, B);
            if (f !== null && f !== undefined) { cv.roundRect(x + w - 122, y + h - 40, 100, 10, 5, C.tile2); cv.roundRect(x + w - 122, y + h - 40, Math.max(10, 100 * Math.max(0, Math.min(1, f))), 10, 5, tone || C.text); }
        }

        ctx.loop('MAIN', 2, guard('main', async () => {
            const cv = ctx.canvas(1600, 520), A = FS.area(cv), d = car.data(), n = store.net(), job = store.job();
            cv.fillRect(0, 0, 1600, 520 + (cv.extra || 0), C.bg);
            const x0 = A.x + 16, w0 = A.w - 32, y0 = A.y + 8;
            // header: what the HUD is doing
            cv.text('HUD', x0, y0 + 40, 36, C.text, B);
            const now = !cr ? ['Cluster renderer missing', C.red] : visible ? ['On your HUD now', C.green] : ['Nothing on the HUD right now', C.faint];
            const tw = cv.textWidth(now[0], 24, M);
            cv.circle(x0 + w0 - tw - 22, y0 + 32, 7, now[1]);
            cv.text(now[0], x0 + w0, y0 + 40, 24, C.dim, Object.assign({ align: 'right' }, M));

            // the live preview: the HUD's own picture on a dark windshield
            const py = y0 + 70, pw = Math.round(w0 * 0.56), ph = 250;
            cv.card(x0, py, pw, ph, 26, [[0, '#10161f'], [1, '#05070a']]);
            cv.text(visible ? 'Live' : 'Example', x0 + 26, py + 42, 22, C.dim, M);
            const pic = visible && lastPic ? lastPic : null;
            if (pic && pic.key !== picVer) { REC.setImage(PREVIEW_ID, D.W, D.H, pic.d); picVer = pic.key; }
            else if (!pic && picVer !== 'sample') { REC.setImage(PREVIEW_ID, D.W, D.H, D.frame({ rows: sample }).d); picVer = 'sample'; }
            const sc = Math.min((pw - 60) / D.W, (ph - 70) / D.H);
            cv.image(PREVIEW_ID, x0 + (pw - D.W * sc) / 2, py + 52 + (ph - 52 - D.H * sc) / 2, D.W * sc, D.H * sc);

            // the car's numbers that feed it
            const sx = x0 + pw + 16, sw2 = Math.round((w0 - pw - 32) / 2), sh = 117;
            const oil = typeof d.oil === 'number' ? d.oil : null, warmAt = num('warm_oil', 80);
            stat(cv, sx, py, sw2, sh, 'Oil', oil === null ? '--' : temp(oil), oil === null ? C.faint : oil >= warmAt ? C.green : C.amber, oil === null ? null : Math.max(0, Math.min(1, (oil - 20) / (warmAt - 20))));
            stat(cv, sx + sw2 + 16, py, sw2, sh, 'Battery', battery !== null ? battery + '%' : '--', battery === null ? C.faint : battery < 30 ? C.amber : C.text, battery !== null ? battery / 100 : null);
            stat(cv, sx, py + sh + 16, sw2, sh, n && n.kind === 'wifi' ? 'Wi-Fi' : 'Network', n ? (n.online ? (n.name || 'Online') : 'Offline') : '--', n && n.online ? C.text : C.faint, null);
            stat(cv, sx + sw2 + 16, py + sh + 16, sw2, sh, 'Store', job ? (job.f !== null ? Math.round(job.f * 100) + '%' : job.phase) : 'Idle', job ? C.blue : C.faint, job ? job.f : null);

            // settings by touch: warm-up, when the info shows, a 10 s preview
            const ry = py + ph + 16, rh = 96;
            const wu = settings.get('warmup') !== false;
            const ww = 380;
            tile(cv, 'warm', x0, ry, ww, rh, () => settings.set('warmup', !wu));
            cv.text('Warm-up', x0 + 24, ry + 44, 26, C.text, B);
            cv.text('Lower redline while cold', x0 + 24, ry + 76, 20, C.dim, M);
            sw(cv, x0 + ww - 100, ry + 26, wu);
            const opts = [['stopped', 'Stopped'], ['park', 'In P'], ['always', 'Always'], ['off', 'Never']], cur = settings.get('info_when') || 'stopped';
            const gx = x0 + ww + 16, gw = w0 - ww - 16 - 236 - 16;
            tile(cv, 'info', gx, ry, gw, rh, null);
            cv.text('Show Store, Wi-Fi, battery', gx + 24, ry + 36, 22, C.dim, M);
            const segW = (gw - 48) / opts.length;
            cv.roundRect(gx + 24, ry + 48, gw - 48, 38, 19, C.tile2);
            opts.forEach((o, i) => {
                const x = gx + 24 + i * segW, on = o[0] === cur;
                if (on) cv.roundRect(x + 3, ry + 51, segW - 6, 32, 16, '#636366');
                cv.text(o[1], x + segW / 2, ry + 74, 20, on ? C.text : C.dim, Object.assign({ align: 'center' }, on ? B : M));
                FS.button(cv, 'when' + o[0], x, ry + 48, segW, 38, press('when' + o[0], () => settings.set('info_when', o[0])), { r: 19, slop: 8 });
            });
            const bx = x0 + w0 - 236, pv = Date.now() < previewUntil;
            cv.roundRect(bx, ry, 236, rh, rh / 2, lit('prev') ? '#409cff' : pv ? C.tile2 : C.blue);
            cv.text(pv ? 'On the HUD…' : 'Preview', bx + 118, ry + 60, 28, C.text, Object.assign({ align: 'center' }, B));
            FS.button(cv, 'prev', bx, ry, 236, rh, press('prev', () => { previewUntil = Date.now() + 10000; }), { r: rh / 2 });
            await ui.image('MAIN_GFX', cv);
        }));
    },
});
