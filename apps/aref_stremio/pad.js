'use strict';
/**
 * pad.js - the touch surface on top of the iDrive knob as a mouse: one finger moves a pointer, a short tap clicks, two fingers scroll.
 * The pointer goes with the finger from its first step; when the touch turns out to be a tap, it is back where the finger came down before it clicks.
 *
 * The car tells fingers (ControllerElements.ZBETouchFrontSide) only in touch mode, which the HMI itself turns on for its handwriting: statusSystemModeFrontSide 3,
 * finger one at X1/Y1, finger two at X2/Y2 (0/0: none), about 0..470 each way, Y upwards; Z1 = 2: no finger though the numbers are not 0. Touch mode is asked for
 * with FrontCCU.ccsControlTouchCCU while the app shows, and given back when it does not.
 *
 *   const pad = createPad({ move(dx, dy), tap(), scroll(dy), now });  pad.feed(value)  pad.reset()
 *   const mode = createMode(signals, log);  mode.want(on)  mode.lost()
 *
 * Node 8.
 */
const MODE = 3, TAP_MS = 230, TAP_MOVE = 13, SCROLL_FROM = 7, SCROLL_PX = 2.4, STEP = 2;
const SLOW = 0.07, FAST = 1.0, GAIN_SLOW = 1.5, GAIN_FAST = 6.5;      // finger speed (pad units a ms) -> screen px a unit: slow is exact, a flick crosses the screen

function createPad(o) {
    const now = o.now || Date.now;
    let g = null;            // the touch that runs: { at, most, x0, y0, far, x, y, n, t, v, rx, ry, sx, sy, moving }
    function done() {
        const d = g; g = null;
        if (!d || d.most !== 1 || d.far > TAP_MOVE || now() - d.at > TAP_MS) return;
        if (d.sx || d.sy) o.move(-d.sx, -d.sy);          // (the finger rolled as it tapped)
        o.tap();
    }
    function feed(v) {
        const q = v || {}, x1 = q.touchCoordinatesX1FrontSide | 0, y1 = q.touchCoordinatesY1FrontSide | 0;
        const x2 = (q.touchCcoordinatesX2FrontSide || q.touchCoordinatesX2FrontSide) | 0, y2 = q.touchCoordinatesY2FrontSide | 0;      // (the car's own spelling)
        const a = x1 || y1, b = x2 || y2, n = (a ? 1 : 0) + (b ? 1 : 0), t = now();
        if (q.statusSystemModeFrontSide !== MODE || !n || (q.touchCoordinatesZ1FrontSide | 0) === 2) { done(); return; }
        const x = n === 2 ? (x1 + x2) / 2 : a ? x1 : x2, y = n === 2 ? (y1 + y2) / 2 : a ? y1 : y2;
        if (!g) { g = { at: t, most: n, x0: x, y0: y, far: 0, x, y, n, t, v: 0, rx: 0, ry: 0, sx: 0, sy: 0, moving: false }; return; }
        g.most = Math.max(g.most, n);
        if (g.n !== n) { g.n = n; g.x = g.x0 = x; g.y = g.y0 = y; g.t = t; return; }       // a finger came or went: no jump
        if (g.x === x && g.y === y) return;                                                 // (each place is told twice)
        let dx = x - g.x, dy = y - g.y, dt = Math.max(8, Math.min(100, t - g.t));
        g.far = Math.max(g.far, Math.abs(x - g.x0) + Math.abs(y - g.y0));
        g.x = x; g.y = y; g.t = t;
        if (g.most === 2) {
            if (n !== 2 || (!g.moving && Math.abs(y - g.y0) < SCROLL_FROM)) return;
            g.moving = true; g.ry += dy * SCROLL_PX;
            const k = Math.trunc(g.ry);
            if (k) { g.ry -= k; o.scroll(k); }
            return;
        }
        if (!g.moving) {
            if (g.far < STEP) return;                                                        // (a resting finger's tremble)
            g.moving = true; dx = x - g.x0; dy = y - g.y0; dt = Math.max(8, t - g.at);
        }
        const sp = Math.sqrt(dx * dx + dy * dy) / dt;
        g.v = g.v ? g.v * 0.45 + sp * 0.55 : sp;
        const k = GAIN_SLOW + (GAIN_FAST - GAIN_SLOW) * Math.max(0, Math.min(1, (g.v - SLOW) / (FAST - SLOW)));
        g.rx += dx * k; g.ry -= dy * k;
        const mx = Math.trunc(g.rx), my = Math.trunc(g.ry);
        if (mx || my) { g.rx -= mx; g.ry -= my; g.sx += mx; g.sy += my; o.move(mx, my); }
    }
    return { feed, reset() { g = null; }, active: () => !!g };
}

const CCU = 'de.bmw.infotainment.controlelements.FrontCCU';
/** touch mode: asked for when want(true), given back with want(false); asked again when the HMI took it (lost()), a few times at most, so the two never fight */
function createMode(signals, log) {
    let proxy = null, on = false, asked = 0, at = 0, alive = 0;
    const ready = Promise.resolve().then(() => signals.proxy(CCU, '1')).then((p) => { proxy = p; }, (e) => log.warn('touch surface: ' + (e && e.message || e)));
    function write(v) {
        if (!proxy) return Promise.resolve();
        at = Date.now(); alive = (alive + 1) % 15;
        return Promise.resolve(signals.set(proxy, 'ccsControlTouchCCU', { aliveControlTouchZBEFrontSide: alive, controlTouchActiveFrontSide: v ? 'TOUCH_AKTIV' : 'TOUCH_NICHT_AKTIV', controlIcon: 15 }))
            .then(() => log.info('touch surface: ' + (v ? 'on' : 'off')), (e) => log.warn('touch surface: ' + (e && e.message || e)));
    }
    return {
        want(v) { v = !!v; if (v === on) return ready; on = v; if (!v) asked = 0; else if (++asked > 6) return ready; return ready.then(() => (on === v ? write(v) : undefined)); },
        lost() { if (on && Date.now() - at > 30000) asked = 0; if (on && asked < 6 && Date.now() - at > 1500) { asked++; write(true); } },
        on: () => on,
    };
}
module.exports = { createPad, createMode, MODE };
