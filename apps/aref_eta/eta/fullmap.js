'use strict';
/**
 * fullmap.js - the full map: BC on the left stalk pressed twice, and the cluster's map spreads from BMW's place for it to
 * BMW's outer rings, end to end, on the panel (Aref, Dec 28; to the rings Dec 30), with BMW's numbers drawn again on it and the speed large. Twice again: back. In between, nothing of the normal cluster is touched:
 * no host, no layer of ours shown, the map in BMW's own slot.
 *
 * The map is Maps on cluster's own picture, hosted (cluster-render PROTOCOL.md "Hosting from layers") through a soft-edged
 * window ("The host's window", needs hello host_window). The display opens and closes the window by itself: one message
 * each, no frames from here. Closed, the picture lies exactly where BMW's slot shows it, so the hand-over isn't seen.
 *
 *   off -> placing (hosted, closed, waiting for its first picture) -> open -> closing -> off
 *   open -> aside (closed again for a BMW pop-up or message) -> open
 *
 * Curtain: a soft dark cross-fade over the switch to and from another app's cluster (Sport): one animation that ends by
 * itself whatever happens here.
 */
const mir = (P) => P.concat(P.slice().reverse().map((p) => [1920 - p[0], p[1]]));
// The full view fills everything between BMW's outer rings (Dec 30, Aref: "full screen, from end to end", as the video he sent): up
// to the ring's thin line on both sides (slot.js FACE_RING, measured from his photos; the left side is its mirror about x = 960),
// up the ring to where it starts (y 93, x 1300) and flat across the middle there (the display's notch hides the middle top: the map
// goes behind it), and across the bottom at y 596, just above BMW's "i" icon and the status row.
// The renderer takes 3-32 points an outline: 14 a side for the ring (none more than 2.4 px off it), 4 for the sign's notch.
const TOP = 93, BOTTOM = 596;
// BMW's speed limit sign (x 520-582, y 577-650 in the photo) stands in the bottom left: the map goes round it, a few px clear
// (the edge fades over SOFT px either side of the outline)
const SIGN = { l: 506, r: 594, top: 568 };      // (the sign's top is 577: 9 px clear, and the edge fades over 8 more)
const SIDE_POINTS = 14;
/** The part of a line from y t to y b (it runs down), its ends on those rows. */
function between(P, t, b) {
    const o = [];
    for (let i = 0; i < P.length - 1; i++) {
        const a = P[i], c = P[i + 1];
        if (!o.length && a[1] < t && c[1] >= t) o.push([a[0] + (c[0] - a[0]) * (t - a[1]) / (c[1] - a[1]), t]);
        if (a[1] >= t && a[1] <= b) o.push(a);
        if (a[1] < b && c[1] > b) o.push([a[0] + (c[0] - a[0]) * (b - a[1]) / (c[1] - a[1]), b]);
    }
    const z = P[P.length - 1];
    if (z[1] >= t && z[1] <= b) o.push(z);
    return o;
}
/** How far the points between a and b of P lie from the line a-b. */
function sag(P, a, b) {
    let m = 0;
    const dx = P[b][0] - P[a][0], dy = P[b][1] - P[a][1], l = Math.hypot(dx, dy) || 1;
    for (let i = a + 1; i < b; i++) m = Math.max(m, Math.abs((P[i][0] - P[a][0]) * dy - (P[i][1] - P[a][1]) * dx) / l);
    return m;
}
/** P cut to n points: the one whose loss bends the line least goes first. */
function fewer(P, n) {
    const keep = P.map((p, i) => i);
    while (keep.length > n) {
        let best = Infinity, at = -1;
        for (let k = 1; k < keep.length - 1; k++) { const e = sag(P, keep[k - 1], keep[k + 1]); if (e < best) { best = e; at = k; } }
        keep.splice(at, 1);
    }
    // each point moved to wherever the two lines beside it bend least (the ring curves most near the top and the right end)
    for (let again = true, n = 0; again && n < 50; n++) {
        again = false;
        for (let k = 1; k < keep.length - 1; k++) {
            let bi = keep[k], bv = Math.max(sag(P, keep[k - 1], keep[k]), sag(P, keep[k], keep[k + 1]));
            for (let j = keep[k - 1] + 1; j < keep[k + 1]; j++) { const v = Math.max(sag(P, keep[k - 1], j), sag(P, j, keep[k + 1])); if (v < bv - 1e-9) { bv = v; bi = j; } }
            if (bi !== keep[k]) { keep[k] = bi; again = true; }
        }
    }
    return keep.map((i) => P[i]);
}
/** The map's outline at the rings: the right ring from the top down, the bottom leftwards round the sign, the mirrored left ring up. */
function ringOutline() {
    const SLOT = require('./slot');          // (when asked for: Sport's cross-fade and the buttons need none of it)
    const R = fewer(between(SLOT.smoothLine(SLOT.FACE_RING, 24), TOP, BOTTOM), SIDE_POINTS).map((p) => [Math.round(p[0] * 10) / 10, Math.round(p[1] * 10) / 10]);
    const L = R.slice().reverse().map((p) => [Math.round((1920 - p[0]) * 10) / 10, p[1]]);
    return R.concat([[SIGN.r, BOTTOM], [SIGN.r, SIGN.top], [SIGN.l, SIGN.top], [SIGN.l, BOTTOM]], L);
}
/** The points of P with the longest edges cut in two, until there are n (the same shape). */
function split(P, n) {
    const Q = P.map((p) => p.slice());
    while (Q.length < n) {
        let best = -1, at = 0;
        for (let i = 0; i < Q.length; i++) { const a = Q[i], b = Q[(i + 1) % Q.length], l = Math.hypot(a[0] - b[0], a[1] - b[1]); if (l > best) { best = l; at = i; } }
        const a = Q[at], b = Q[(at + 1) % Q.length];
        Q.splice(at + 1, 0, [Math.round((a[0] + b[0]) * 5) / 10, Math.round((a[1] + b[1]) * 5) / 10]);
    }
    return Q;
}
// the outline of BMW's map between the gauges (cluster px, from Aref's photo), and the one at the rings; both the same number of points
const pics = () => require('./fullpics');      // (made when the map first opens, not when the file loads)
/** CSS's cubic-bezier(x1, y1, x2, y2) as a function of the time 0-1 (Dec 30, the renderer's easing of the window). */
function bezier(x1, y1, x2, y2) {
    const f = (a, b, c, t) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t * c;
    return (x) => {
        if (x <= 0) return 0;
        if (x >= 1) return 1;
        let lo = 0, hi = 1;
        for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (f(x1, x2, 1, m) < x) lo = m; else hi = m; }
        return f(y1, y2, 1, (lo + hi) / 2);
    };
}
// opening: a short ease in, a long settle; closing: the same turned, a little quicker
const EASE_OPEN = bezier(0.5, 0, 0.1, 1), EASE_CLOSE = bezier(0.6, 0, 0.2, 1);
/** How far open the window is (0-1) t ms into opening from `from`, or closing to 0 from `from` (a move turned round takes its share of the time). */
const openAt = (t, from, ms) => { const d = ms * (1 - from); return from + (1 - from) * EASE_OPEN(d > 0 ? t / d : 1); };
const closeAt = (t, from, ms) => { const d = ms * from; return from * (1 - EASE_CLOSE(d > 0 ? t / d : 1)); };
/** The time (ms into a full opening / closing) the window is open by o: the inverse of the above, by halving. */
function timeAt(o, opening) {
    let lo = 0, hi = 1;
    for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2, v = opening ? EASE_OPEN(m) : 1 - EASE_CLOSE(m); if (opening ? v < o : v > o) lo = m; else hi = m; }
    return (lo + hi) / 2 * (opening ? OPEN_MS : CLOSE_MS);
}
/** Signed distance of (x, y) from a closed outline, inside positive (as the renderer works it). */
function outlineDist(P, x, y) {
    let best = Infinity, inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
        const a = P[j], b = P[i], dx = b[0] - a[0], dy = b[1] - a[1], l = dx * dx + dy * dy, t = l > 0 ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / l)) : 0;
        const ex = x - a[0] - t * dx, ey = y - a[1] - t * dy;
        best = Math.min(best, ex * ex + ey * ey);
        if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * dx / dy) inside = !inside;
    }
    return inside ? Math.sqrt(best) : -Math.sqrt(best);
}
/** How far open the window is (0-1) when its edge reaches (x, y): the edge is where the two distances, mixed by it, are 0. */
function reach(x, y) {
    // (the numbers lie on the ring: the edge counts as on one when it is the soft edge's width and a little short of it)
    const dc = outlineDist(geo().CLOSED, x, y), dop = outlineDist(geo().OPEN, x, y) + SOFT + 4;
    if (dc >= 0) return 0;
    return dc / (dc - dop);
}
const WIDGET_LEAD_MS = 100, FADE_MS = 150, LEAD_MS = 60, SPEED_IN_MS = 300;       // a number fades in over FADE_MS, LEAD_MS before the edge is on it; the speed in the last SPEED_IN_MS
let shapes = null;
const geo = () => {
    if (!shapes) {
        const open = ringOutline();
        shapes = { OPEN: open, CLOSED: split(mir([[700, 200], [640, 200], [596, 206], [520, 285], [434, 388], [455, 470], [478, 540], [495, 594], [700, 598]]), open.length) };
    }
    return shapes;
};
// the part of the 1088 x 480 map used (its lower 416 rows), closed 1:1 where BMW's slot has it (416, 120); open at 1.5 x, 1632 x 624
// (x 144-1776, y 0-624: the outline and its edge inside, the car's arrow, at map y 256-440, lands at y 288-564: the middle of it)
const SRC = { x: 0, y: 64, w: 1088, h: 416 }, RECT = { x: 144, y: 0, w: 1632, h: 624 }, FROM = { x: 416, y: 184, w: 1088, h: 416 };
const OPEN_MS = 900, CLOSE_MS = 700, ASIDE_MS = 320, SOFT = 8, PLACE_MAX_MS = 6000, GONE_MS = 1500, POLL_MS = 80, OPEN_POLL_MS = 300, NEAR_MS = 1800, SPEED_MS = 150, ASIDE_MIN_MS = 400;
const CLEAR_FS = '#version 100\nprecision mediump float;\nvoid main() { gl_FragColor = vec4(0.0); }';
const BC = 0x40, TAP_MS = 700, DOUBLE_MS = 650, BOUNCE_MS = 30, GAP_MS = 50;

/** BC pressed twice: the stalk's bits (de.bmw.body.Light IndicatorSteeringColumn operationColumnStalks). */
class DoublePress {
    constructor(fn) { this.fn = fn; this.down = 0; this.last = 0; this.raw = null; }
    feed(v, now) {
        if (typeof v !== 'number' || !isFinite(v) || v < 0 || v >= 255) return;
        const was = this.raw; this.raw = v;
        if (was === null) return;                               // what it was at the start is no press
        const d = !!(v & BC);
        if (d === !!(was & BC)) return;
        if (d) { this.down = now; return; }
        if (!this.down || now - this.down > TAP_MS) { this.down = this.last = 0; return; }      // held: BMW's own reset
        // a contact bouncing: too short a press, or down again too soon, is not a second one
        if (now - this.down < BOUNCE_MS || (this.last && this.down - this.last < GAP_MS)) { this.down = 0; return; }
        if (this.last && this.down - this.last <= DOUBLE_MS) { this.last = 0; this.fn(); } else this.last = now;
        this.down = 0;
    }
}

/** A value a button sends, as one short text (the same press always the same). */
const say = (v) => { try { return JSON.stringify(v); } catch (e) { return String(v); } };
/**
 * The button that flips the full map, pressed twice. BC on the stalk where the car says so (its own bit, or the cluster's BC page
 * changing twice), and any other button he picked himself: learn(), then that button twice within LEARN_MS; which one it was is
 * read off from which one was pressed twice. (Dec 30, Aref's car: BC is not reported at all, and the scroll wheel, used for
 * it till then, opens BMW's music list and picks the marked song)
 * o: { flip(how), learned() -> { sig, val } or null, save({ sig, val }), note(line), told(text), now() }
 */
const LEARN_MS = 20000, LEARN_GAP_MS = 2500, PICK_MS = 1100;
const NOT_PRESSED = /KEINE|NICHT_GEDRUECKT|BERUEHRT|UNGUELTIG|UNBEFUELLT|RESERVIERT|UNWIRKSAM/;      // (BMW's words for: nothing, only touched, no value)
class Buttons {
    constructor(o) {
        this.o = o; this.now = o.now || Date.now; this.flipAt = -1e9; this.page = null; this.pageAt = -1e9; this.noted = {};
        this.stalk = new DoublePress(() => this._flip('BC on the stalk')); this.last = {}; this.pressAt = -1e9; this.seen = null; this.until = 0;
    }
    _flip(how) { const t = this.now(); if (t - this.flipAt < 900) return; this.flipAt = t; this.o.flip(how); }       // (both BC ways may see the same two presses)
    /** What the car sends, a few times each: the logs tell which buttons this car reports. */
    _note(k, v) { const n = this.noted[k] = this.noted[k] || { last: undefined, n: 0 }; if (v === n.last || n.n >= 30) return; n.last = v; n.n++; this.o.note('button ' + k + ': ' + v); }
    learning() { return this.now() < this.until; }
    learn() { this.seen = {}; this.until = this.now() + LEARN_MS; this.o.note('full map button: waiting for a double press'); if (this.o.told) this.o.told('Press the button you want twice.'); }
    stopLearning() { this.until = 0; this.seen = null; }
    onStalk(v) {
        const raw = v && typeof v === 'object' ? v.operationColumnStalks : v;
        this._note('stalk', say(raw)); this.stalk.feed(raw, this.now());
    }
    onPage(v) {
        const p = v && v.statusActivationInstrumentPackBC;
        if (typeof p !== 'number' || p >= 2147483647) return;
        this._note('BC page', p);
        const was = this.page, t = this.now(); this.page = p;
        if (was === null || was === p) return;
        if (t - this.pageAt <= DOUBLE_MS + 250) { this.pageAt = -1e9; this._flip('BC, by the cluster\'s page'); } else this.pageAt = t;
    }
    /**
     * Any other button's signal: sig its name, v what it sends, often several buttons in one ({ FBM1: ..., FBM2: ... }): each on its own. The
     * times are when it reached us, which on a busy moment is bunched up. (Dec 30, his car's numbered buttons: touched, pressed, touched, let go:
     * only the presses count. Read as one value before, two presses never looked like two)
     */
    onAny(sig, v) {
        this._note(sig, say(v));
        const all = v && typeof v === 'object' ? v : { value: v };
        Object.keys(all).forEach((k) => { if (typeof all[k] !== 'object') this._button(sig + '.' + k, all[k]); });
    }
    _button(key, x) {
        const L = this.last[key], first = !L, down = typeof x === 'string' ? !NOT_PRESSED.test(x) : !first && x !== L.rest;
        const b = L || (this.last[key] = { rest: x, down: down });
        if (first) return;                                                // what it was at the start is no press
        const was = b.down; b.down = down;
        if (!down || was) return;
        const t = this.now(), val = say(x);
        if (this.learning()) {
            this.o.note('full map button: saw ' + key + ' = ' + val);
            const S = this.seen;
            if (S.key === key && S.val === val && t - S.at <= LEARN_GAP_MS) { this._learned(key, val); return; }
            this.seen = { key: key, val: val, at: t };
            if (this.o.told) this.o.told('Got it. Once more.');
            return;
        }
        const p = this.o.learned();
        if (!p || p.sig !== key || p.val !== val) return;
        if (t - this.pressAt <= PICK_MS) { this.pressAt = -1e9; this._flip('the button he picked'); } else this.pressAt = t;
    }
    _learned(sig, val) {
        this.until = 0; this.seen = null; this.pressAt = -1e9;
        this.o.save({ sig: sig, val: val }); this.o.note('full map button: ' + sig + ' = ' + val); if (this.o.told) this.o.told('Button saved. Press it twice to flip the map.');
        this._flip('the button he picked, just learned');
    }
}

class FullMap {
    /**
     * o: { cr() -> client, mapShown(), foreign(), save(on), note(line), later(fn, ms), now(),
     *      speed() -> km/h or null (the car's speed signal), gauge() -> true, 'off' (engine off: BMW shows OFF) or false, popup() -> a BMW pop-up or message is up (the strip is aside for it) }
     */
    constructor(o) {
        this.o = o; this.want = false; this.phase = 'off'; this.at = 0; this.ref = null; this.seen = 0; this.lost = 0; this.timer = null;
        this.fails = 0; this.dress = null; this.mo = { dir: -1, t0: 0, from: 0, ms: 0 }; this.widgetAt = null; this.sp = null; this.spShown = null; this.spTurn = 0; this.numTurn = 0;
        this.now = o.now || Date.now; this.later = o.later || setTimeout;
    }
    /** What the cluster tool lacks for this, in words ('' when nothing). */
    lacks() {
        const cr = this.o.cr();
        if (!cr) return 'no cluster tool';
        if (!cr.ready) return 'not connected yet';
        return [!cr.hostLayers && 'a host from layers', !cr.hostWindow && 'a host\'s window (cluster-render 0.11.7 and up)'].filter(Boolean).join(', ');
    }
    can() { return !this.lacks(); }
    /** The map is on the panel, or on its way there. */
    hosting() { return this.phase !== 'off'; }
    /** Hosting, or just given back (the map's slot takes a moment to say it is shown again). */
    near() { return this.phase !== 'off' || (this.at && this.now() - this.at < NEAR_MS); }
    /**
     * The full view covers the widget's place: the widget fades as the map's edge reaches it (a little ahead, its fade takes ~0.2 s), and is back as
     * the edge on the way out has passed it (Dec 30). A BMW pop-up keeps it away.
     */
    open() {
        if (this.phase === 'aside') return true;
        const ow = this._widgetO();
        if (this.phase === 'open') return this.uAt(this.now() + WIDGET_LEAD_MS) >= ow;
        if (this.phase === 'closing') return this.uAt(this.now()) >= ow;
        return false;
    }
    /** How long the widget has been away, ms, or -1 while it is not. */
    away() {
        if (!this.open()) { this.awayAt = 0; return -1; }
        if (!this.awayAt) this.awayAt = this.now();
        return this.now() - this.awayAt;
    }
    /** How far open the window is when its edge is on the widget (its centre at the default place). */
    _widgetO() { if (this.widgetO === undefined) this.widgetO = reach(1531, 354); return this.widgetO; }
    /** How far open it is now (0-1), as the display plays it. */
    uAt(now) {
        const m = this.mo, t = Math.max(0, now - m.t0);
        return m.ms ? (m.dir > 0 ? openAt(t, m.from, m.ms) : closeAt(t, m.from, m.ms)) : 0;
    }
    set(on) {
        if (on && !this.can()) { this.o.note('full map: the cluster tool can\'t do it yet, it lacks ' + this.lacks()); return false; }
        if (on !== this.want) { this.want = on; if (this.o.save) this.o.save(on); this.o.note('full map: ' + (on ? 'on' : 'off')); }
        this.tick();
        return true;
    }
    toggle() { return this.set(!this.want); }

    _host(opened, ms) {
        // (the turn card: centred, just under the notch's bottom (y ~125), inside the rect)
        this.o.cr().host('panel', { target: 'map', x: RECT.x, y: RECT.y, w: RECT.w, h: RECT.h, src_x: SRC.x, src_y: SRC.y, src_w: SRC.w, src_h: SRC.h,
            card_x: 960, card_top: 132, card_w: 412, window: { closed: geo().CLOSED, open: geo().OPEN, from: FROM, soft: SOFT, ms: ms, opened: opened } });
    }
    _go(phase) { this.phase = phase; this.at = this.now(); if (this.o.changed) this.o.changed(phase); }
    _poll() {
        if (this.timer || this.phase === 'off') return;
        this.timer = this.later(() => { this.timer = null; try { this.tick(); } catch (e) { this.o.note('full map: ' + e.message); } this._poll(); }, this.phase === 'open' ? OPEN_POLL_MS : POLL_MS);
    }
    /** Gone at once (another app's cluster takes the panel, or something is wrong); want stays, so it can come back. */
    drop(why) {
        if (this.phase === 'off') return;
        this.o.note('full map: put away (' + why + ')');
        try { this.o.cr().unhost('map'); this.o.cr().set(this.ref, { visible: false }); } catch (e) { /* the client is gone: its host too */ }
        this._hideAll();
        this._go('off');
    }
    /** What the cluster says of our host: live or waiting, and why (once each, for the log). */
    _attach(cr) {
        if (!cr || cr.fullMapSeen || typeof cr.on !== 'function') return;
        cr.fullMapSeen = true;
        cr.on('hosting', (target, ev) => {
            const k = (ev && ev.state) + ' ' + ((ev && ev.reason) || '');
            if (target === 'map' && k !== this.hostSaid) { this.hostSaid = k; this.o.note('full map: the map\'s host is ' + k.trim()); }
        });
    }
    /** The renderer's status text: whether the map's video on the panel has its picture. */
    status(text) {
        if (this.phase === 'off') return;
        const m = /^layer \d+ video of waze-on-cluster\S* on panel, [^\n]*: (\w+)[^\n]*\n\s+(\d+) sent,/m.exec(text);
        if (m && m[1] === 'shown' && Number(m[2]) > 0) { this.lost = 0; if (!this.seen) this.seen = this.now(); } else if (!this.lost) this.lost = this.now();
    }
    tick() {
        const now = this.now(), cr = this.o.cr();
        if (this.phase !== 'off' && !this.can()) { this.drop('the cluster tool is gone'); return; }
        if (this.phase !== 'off' && this.o.foreign()) { this.drop('another app\'s cluster'); return; }
        const pop = !!(this.o.popup && this.o.popup());
        if (this.phase === 'off') {
            if (!this.want || !this.can() || this.o.foreign() || !this.o.mapShown() || now < (this.notBefore || 0)) return;
            this._attach(cr);
            if (!this.ref) this.ref = cr.effect({ target: 'panel', klass: 'content', z: 1, x: RECT.x, y: RECT.y, w: RECT.w, h: RECT.h, fs: CLEAR_FS, visible: false });
            cr.set(this.ref, { visible: true });
            this._dress();
            this.seen = this.lost = 0;
            this._host(false, OPEN_MS);
            this._go('placing');
        } else if (this.phase === 'placing') {
            if (!this.want) this._close();
            else if (this.seen) { this.o.note('full map: its picture was there after ' + (this.seen - this.at) + ' ms, opening'); this.fails = 0; this._open(); }
            else if (now - this.at > PLACE_MAX_MS) { this.drop('no picture after ' + (now - this.at) + ' ms'); this.notBefore = now + Math.min(300000, 10000 * Math.pow(2, this.fails++)); }
        } else if (this.phase === 'open') {
            if (!this.want) this._close();
            else if (this.lost && now - this.lost > GONE_MS) this.drop('the map stopped');
            else if (pop) { this.o.note('full map: a BMW pop-up, the map steps aside'); const u = this.uAt(now); this._host(false, ASIDE_MS); this._go('aside'); this._motion(-1, u, ASIDE_MS); }
        } else if (this.phase === 'aside') {
            // BMW's pop-up is in its own slot, which the closed map leaves free; the map spreads again once it is gone
            if (!this.want) this._close();
            else if (this.lost && now - this.lost > GONE_MS) this.drop('the map stopped');
            else if (!pop && now - this.at >= ASIDE_MIN_MS) { this._open(); }
        } else if (this.phase === 'closing') {
            if (this.want) this._open();
            else if (now - this.at >= CLOSE_MS + 60) { cr.unhost('map'); cr.set(this.ref, { visible: false }); this._hideAll(); this._go('off'); }
        }
        if (this.phase !== 'off') { if (cr.status) cr.status(); this._poll(); }
    }
    _open() { const u = this.uAt(this.now()); this._host(true, OPEN_MS); this._go('open'); this._motion(1, u, OPEN_MS); this._speedLoop(); this._wake(true); }
    _close() { const u = this.uAt(this.now()); this._host(false, CLOSE_MS); this._go('closing'); this._motion(-1, u, CLOSE_MS); this._wake(false); }
    /** The widget's fade is asked for at the right moment: Slot.fade is called by the app's tick, which is told when something changes. */
    _wake(opening) {
        const ch = () => { if (this.o.changed) this.o.changed(this.phase); }, ow = this._widgetO(), u = this.uAt(this.now());
        const t = opening ? timeAt(ow, true) - (u > 0 ? timeAt(u, true) : 0) - WIDGET_LEAD_MS : timeAt(ow, false) - (u < 1 ? timeAt(u, false) : 0);
        [Math.max(0, t) + 10, Math.max(0, t) + 330, (opening ? OPEN_MS : CLOSE_MS) + 80].forEach((ms) => this.later(ch, ms));
    }

    /**
     * BMW's numbers and the speed: ONE picture (an asset) and a layer each that shows its part of it (fullpics.js), hidden. Each number comes in
     * as the map's edge reaches it: its own start, from where it lies between the two outlines. Without the client's pieces for it
     * (an older kit) the map opens without them.
     */
    _dress() {
        if (this.dress !== null) return;
        const cr = this.o.cr();
        this.dress = false;
        if (!cr || !cr.asset || !cr.effect || !cr.bind || !cr.pixels || !cr.animate || !cr.uniform) { this.o.note('full map: no numbers or speed on it (the kit\'s client lacks effects)'); return; }
        try {
            const P = pics(), at = P.build(TOP + 2), layers = [];
            if (!at) return;
            const asset = cr.asset({ target: 'panel', format: 'rgba8', w: at.w, h: at.h, sampling: 'bilinear' });
            const mk = (r, fs, z, u, p, name) => {
                const ref = cr.effect({ target: 'panel', klass: 'content', z: z, x: r.x, y: r.y, w: r.w, h: r.h, fs: fs, visible: false });
                cr.bind(ref, 'u_pic', asset); cr.uniform(ref, 'u_r', u); cr.uniform(ref, 'u_p', p); cr.uniform(ref, 'u_o', [0]);
                const L = { ref: ref, anim: 0, name: name }; layers.push(L); return L;
            };
            let lastT = 0;
            at.items.forEach((it, i) => {
                // when the edge is on it (open by `o` of the way), and the fade around that
                const o = reach(it.x + it.w / 2, it.y + it.h / 2), t = Math.max(0, Math.min(OPEN_MS - FADE_MS, timeAt(o, true) - LEAD_MS));
                lastT = Math.max(lastT, t);
                const L = mk(it, P.NUM_FS, 40 + i, it.u, [EASE_OPEN(t / OPEN_MS), EASE_OPEN((t + FADE_MS) / OPEN_MS), 0, 0], it.name);
                L.o = o; if (it.name === 'OFF') this.offLayer = L;
            });
            // the speed last: after the last number has started, and over the end of the move
            const ts = Math.min(OPEN_MS - 150, Math.max(OPEN_MS - SPEED_IN_MS, lastT + 40)), sp = at.speed, ps = [EASE_OPEN(ts / OPEN_MS), EASE_OPEN(Math.min(OPEN_MS, ts + SPEED_IN_MS - 40) / OPEN_MS), sp.slide, sp.slide];
            const S = mk(sp.rect, P.SPEED_FS, 60, sp.u, ps, 'speed'); this.speedRef = S.ref;
            cr.uniform(S.ref, 'u_s', [0, 0, 0, 0]); cr.uniform(S.ref, 'u_t', [sp.trim]);
            if (at.unit) mk(at.unit.rect, P.NUM_FS, 61, at.unit.u, [ps[0], ps[1], at.unit.slide, at.unit.slide], 'unit');
            cr.pixels(asset, null, at.rgba);
            this.dress = layers; this.atlas = { w: at.w, h: at.h }; this.shownNums = false;
        } catch (e) { this.dress = false; this.o.note('full map: numbers and speed: ' + e.message); }
    }
    /**
     * The window's own move, sent to the numbers' layers as keys of u_o every 1/60 s of it, once: they come in as it opens and go as it closes,
     * each when the edge is on it (the display plays the keys by itself; nothing is sent per frame). dir 1 opening, -1 closing, from how open it was.
     */
    _motion(dir, from, ms) {
        const cr = this.o.cr(), turn = ++this.numTurn;
        this.mo = { dir: dir, t0: this.now(), from: from, ms: ms };
        if (!this.dress || !cr) return;
        const d = dir > 0 ? ms * (1 - from) : ms * from, keys = [];
        for (let t = 0, last = -1; ; t += 1000 / 60) {
            const tt = Math.min(d, Math.round(t));
            if (tt !== last) { keys.push(tt + ':' + (Math.round((dir > 0 ? openAt(tt, from, ms) : closeAt(tt, from, ms)) * 100000) / 100000)); last = tt; }
            if (t >= d) break;
        }
        if (keys.length < 2) keys.push((d + 1) + ':' + (dir > 0 ? 1 : 0));
        this.shownNums = true;
        this.dress.forEach((L) => {
            try {
                cr.set(L.ref, { visible: this._wants(L) });
                L.anim = cr.animate(L.ref, { anim: L.anim, property: 'uniform', name: 'u_o', interp: 'linear', keys: keys.join(' ') }) || L.anim;
            } catch (e) { /* the client is gone */ }
        });
        this.offOn = this._engineOff(); this.bareNow = !!(this.o.bare && this.o.bare());
        if (dir > 0) this._speed(true);
        else this.later(() => { if (turn === this.numTurn && this.mo.dir < 0) { this.shownNums = false; this.dress.forEach((L) => { try { cr.set(L.ref, { visible: false }); } catch (e) { /* gone */ } }); } }, d + 60);
    }
    /** Whether a layer shows now: OFF with the engine off, BMW's numbers while BMW shows them (Dec 30: none in the car's "living" state), the speed always. */
    _wants(L) {
        if (L.name === 'speed' || L.name === 'unit') return true;
        if (this.o.bare && this.o.bare()) return false;
        return L !== this.offLayer || this._engineOff();
    }
    _bareSync() {
        const b = !!(this.o.bare && this.o.bare()), cr = this.o.cr();
        if (b === !!this.bareNow || !this.dress || !cr || !this.shownNums) return;
        this.bareNow = b; this.dress.forEach((L) => cr.set(L.ref, { visible: this._wants(L) }));
    }
    /** All of it hidden at once (Sport, a map that stopped, a client gone). */
    _hideAll() {
        const cr = this.o.cr(); ++this.numTurn;
        this.mo = { dir: -1, t0: this.now(), from: 0, ms: 0 }; this.shownNums = false;
        if (!this.dress || !cr) return;
        this.dress.forEach((L) => { try { if (L.anim) cr.stop(L.ref, L.anim); L.anim = 0; cr.uniform(L.ref, 'u_o', [0]); cr.set(L.ref, { visible: false }); } catch (e) { /* gone */ } });
    }
    /** The car's speed on the readout: mph, smoothed, changed only when the whole number is clear of the last (no flicker at .5). */
    _speed(force) {
        const cr = this.o.cr();
        if (!this.speedRef || !cr) return;
        const kmh = this.o.speed ? this.o.speed() : null;
        if (typeof kmh !== 'number' || !isFinite(kmh) || kmh < 0 || kmh > 400) { if (this.spShown !== null) { this.spShown = null; this.sp = null; cr.uniform(this.speedRef, 'u_s', pics().speedUniform(null)); } return; }
        const mph = kmh * 0.621371;
        this.sp = this.sp === null ? mph : this.sp + 0.5 * (mph - this.sp);
        if (this.spShown === null || Math.abs(this.sp - this.spShown) >= 0.6 || (this.sp < 0.3 && this.spShown !== 0)) {
            this.spShown = this.sp < 0.3 ? 0 : Math.round(this.sp);
            cr.uniform(this.speedRef, 'u_s', pics().speedUniform(this.spShown));
        } else if (force) cr.uniform(this.speedRef, 'u_s', pics().speedUniform(this.spShown));
    }
    _engineOff() { return !!(this.o.gauge && this.o.gauge() === 'off'); }
    /** BMW's OFF under the right 0 shows with the engine off, and the map hides most of it (a stray F is left): ours then, as it is not otherwise. */
    _offSync() {
        const L = this.offLayer, cr = this.o.cr();
        if (!L || !cr || !this.shownNums) return;
        const need = this._engineOff();
        if (need === this.offOn) return;
        this.offOn = need;
        cr.set(L.ref, { visible: this._wants(L) });
    }
    _speedLoop() {
        const turn = ++this.spTurn, run = () => {
            if (turn !== this.spTurn || this.phase !== 'open') return;
            try { this._bareSync(); this._speed(false); this._offSync(); } catch (e) { this.o.note('full map: speed: ' + e.message); }
            this.later(run, SPEED_MS);
        };
        this.later(run, SPEED_MS);
    }
}

const CURTAIN_FS = '#version 100\nprecision highp float;\nuniform float u_a;\nvarying vec2 v_uv;\n' +
    'void main() { vec2 p = abs(v_uv * 2.0 - 1.0); float d = pow(pow(p.x, 4.0) + pow(p.y, 4.0), 0.25); gl_FragColor = vec4(0.0, 0.0, 0.0, u_a * (1.0 - smoothstep(0.86, 1.0, d))); }';
const IN_MS = 150, HOLD_MAX_MS = 900, OUT_MS = 340;
class Curtain {
    constructor(o) { this.o = o; this.ref = null; this.up = 0; this.now = o.now || Date.now; this.later = o.later || setTimeout; }
    /** How dark it is now, as the display plays it (0-1). */
    level() {
        if (!this.up) return 0;
        const s = (u) => { u = Math.max(0, Math.min(1, u)); return u * u * (3 - 2 * u); }, t = this.now() - this.up;
        if (this.lifted) return 1 - s((this.now() - this.liftAt) / OUT_MS);
        return t < this.inMs ? this.from + (1 - this.from) * s(t / this.inMs) : 1 - s((t - HOLD_MAX_MS) / OUT_MS);
    }
    /**
     * Dark now, clear by itself after HOLD_MAX_MS at the latest; lifted as soon as ready() says what is behind it is there,
     * or after max ms. Drawn again while it is up: on from how dark it is.
     */
    draw(ready, max) {
        const cr = this.o.cr();
        if (!cr || !cr.ready || !cr.effect || !cr.animate) return;
        // (its bottom above BMW's row of warning lights; under it nothing of theirs is hidden)
        if (!this.ref) this.ref = cr.effect({ target: 'panel', klass: 'overlay', z: 60, x: 60, y: 80, w: 1800, h: 576, fs: CURTAIN_FS, visible: false });
        const from = this.level(), a = Math.round(from * 1000) / 1000;
        if (!this.up) { cr.uniform(this.ref, 'u_a', [0]); cr.set(this.ref, { visible: true }); }
        this.from = from; this.inMs = Math.max(40, Math.round(IN_MS * (1 - from)));
        this.up = this.now(); this.lifted = false;
        this.anim = cr.animate(this.ref, { anim: this.anim, property: 'uniform', name: 'u_a', interp: 'ease_in_out', keys: '0:' + a + ' ' + this.inMs + ':1 ' + HOLD_MAX_MS + ':1 ' + (HOLD_MAX_MS + OUT_MS) + ':0' });
        this._hideAfter(HOLD_MAX_MS + OUT_MS + 100);
        const turn = this.turn, look = () => {
            if (turn !== this.turn || this.lifted) return;
            if ((ready && ready()) || this.now() - this.up >= (max || HOLD_MAX_MS)) this.lift(); else this.later(look, 50);
        };
        this.later(look, IN_MS + 50);
    }
    lift() {
        if (!this.up || this.lifted) return;
        const t = this.now() - this.up;
        if (t >= HOLD_MAX_MS) { this.lifted = true; return; }
        if (t < this.inMs + 20) return;               // (not dark yet: looked at again in a moment)
        this.lifted = true; this.liftAt = this.now();
        this.anim = this.o.cr().animate(this.ref, { anim: this.anim, property: 'uniform', name: 'u_a', interp: 'ease_in_out', keys: '0:1 ' + OUT_MS + ':0' });
        this.o.note('cluster switch: dark for ' + t + ' ms, then faded in');
        this._hideAfter(OUT_MS + 100);
    }
    _hideAfter(ms) {
        const n = this.turn = (this.turn || 0) + 1;
        this.later(() => { if (n === this.turn && this.ref) { this.up = 0; try { this.o.cr().set(this.ref, { visible: false }); } catch (e) { /* gone */ } } }, ms);
    }
}

module.exports = { FullMap, DoublePress, Buttons, LEARN_MS, Curtain, reach, timeAt, openAt, closeAt, EASE_OPEN, EASE_CLOSE, FADE_MS, LEAD_MS, SPEED_IN_MS, outlineDist, RECT, FROM, SRC, OPEN_MS, CLOSE_MS, ASIDE_MS, SOFT, TOP, BOTTOM, SIGN, HOLD_MAX_MS, OUT_MS, CURTAIN_FS, CLEAR_FS };
Object.defineProperty(module.exports, 'OPEN', { enumerable: true, get: () => geo().OPEN });
Object.defineProperty(module.exports, 'CLOSED', { enumerable: true, get: () => geo().CLOSED });
