'use strict';
/**
 * navpill.js - Apple Maps' directions and the arrival in one glass pill under the map, between the ends of BMW's frame line (Jan 1, Aref picked it from drawings on his
 * own photo: "I like the one you made"). The map is left exactly as it is. One layer draws all of it, so glass and words come and go as one:
 *   the glass   the map's own bottom edge, blurred (Maps on cluster writes it, 72 x 16, /dev/shm/waze-map-glass.rgba), a little light from above, a thin bright rim
 *   the words   the next turn (waze-next-turn.json, from the phone), the lanes (the phone's, through BMW's guidance service), the arrival, minutes and miles (route.js)
 * Three sizes, its foot always in the same place: normal; lanes (while the phone shows them); near (the turn is close: it takes the room).
 * While it is on, /dev/shm/waze-own-turn is kept fresh: Maps on cluster then shows no other directions card. This app gone, that card is back by itself; any part
 * missing, the plain arrival strip is there as before.
 */
const fs = require('fs');
const path = require('path');
const { Canvas } = require('./kit/canvas');
const ICONS = require('./navicons');

const W = 420, WT = 390, PAD = 14, FOOT = 696, CX = 960, HN = 82, HT = 106, HL = 146, HM = HL;          // (px of the cluster. BMW's line ends at x 756 and 1167, y 619, and opens outward below: the low pill follows it, W wide; the taller ones, beside its tips, are WT)
const RECT = { x: CX - W / 2 - PAD, y: FOOT - HM - PAD, w: W + 2 * PAD, h: HM + 2 * PAD };
const TURN = '/dev/shm/waze-next-turn.json', GLASS = '/dev/shm/waze-map-glass.rgba', OWN = '/dev/shm/waze-own-turn', TOOL = '/var/opt/waze-on-cluster/current';
const GW = 72, GH = 16, OWN_MS = 4000, MAP_MS = 125, GLASS_MS = 40, GROW_MS = 260, IN_MS = 220, OUT_MS = 110, NEAR_M = 300, NEAR_OUT_M = 420;

const FS = '#version 100\nprecision highp float;varying vec2 v_uv;uniform sampler2D u_map;uniform sampler2D u_txt;uniform float u_h;uniform float u_w;uniform float u_a;uniform float u_t;uniform float u_on;'
    + 'const vec2 S=vec2(' + RECT.w + '.0,' + RECT.h + '.0);'
    + 'void main(){vec2 q=v_uv*S-vec2(' + PAD + '.0);'                                   // px from the tallest pill's top left
    + 'float top=' + HM + '.0-u_h;vec2 c=vec2(' + (W / 2) + '.0,top+u_h*0.5);float r=min(u_h*0.5,41.0);'
    + 'vec2 b=abs(q-c)-(vec2(u_w*0.5,u_h*0.5)-r);float d=length(max(b,0.0))+min(max(b.x,b.y),0.0)-r;'
    + 'float m=clamp(0.5-d,0.0,1.0),y=clamp((q.y-top)/u_h,0.0,1.0);'
    + 'vec3 g=texture2D(u_map,vec2(clamp(q.x/' + W + '.0,0.0,1.0),0.06+0.88*y)).rgb;float l=dot(g,vec3(0.3333));g=(vec3(l)+(g-l)*1.3)*1.03;'
    + 'g=mix(g,vec3(0.085,0.10,0.135),0.24);g=mix(vec3(0.13,0.155,0.205),g,u_on);'
    + 'g+=0.06*(1.0-y)*(1.0-y);float e=(d+1.3)/1.15;g+=exp(-e*e)*(0.27*pow(1.0-y,2.2)+0.035+0.085*pow(y,8.0));'
    + 'vec4 t=texture2D(u_txt,q/vec2(' + W + '.0,' + HM + '.0));float i=step(0.0,q.x)*step(q.x,' + W + '.0)*step(0.0,q.y)*step(q.y,' + HM + '.0);'
    + 'g=mix(clamp(g,0.0,1.0),t.rgb,t.a*u_t*i);'
    + 'float s=0.34*exp(-max(d,0.0)/5.5)*smoothstep(13.5,7.0,d),a=m+s*(1.0-m);gl_FragColor=vec4(g*(m/max(a,0.004)),a*u_a);}';

/* ---------- the lanes, as the car tells them (GuidingTypes.CurrentLaneGuiding; its names and numbers as in the unit's catalog, checked against a recorded drive with Apple Maps) ---------- */
const DIRS = ['NONE', 'STRAIGHT_ON', 'LEFT', 'SLIGHT_LEFT', 'HARD_LEFT', 'RIGHT', 'SLIGHT_RIGHT', 'HARD_RIGHT', 'UTURN_RIGHT', 'UTURN_LEFT'];
const ANGLE = { STRAIGHT_ON: 0, SLIGHT_LEFT: -45, LEFT: -90, HARD_LEFT: -135, UTURN_LEFT: -180, SLIGHT_RIGHT: 45, RIGHT: 90, HARD_RIGHT: 135, UTURN_RIGHT: 180 };
const dirOf = (v) => { const n = typeof v === 'number' ? DIRS[v] : v; return ANGLE[n] !== undefined ? n : null; };
/** [{ go: [directions to take], more: [its other arrows], on }] left to right, or null: none shown, or nothing that says which to take. */
function lanes(v) {
    const row = v && Array.isArray(v.rows) ? v.rows[0] : null, L = row && Array.isArray(row.lanes) ? row.lanes : null;
    if (!L || L.length < 2 || L.length > 16) return null;
    const list = (a) => (Array.isArray(a) ? a : []).map(dirOf).filter(Boolean);
    const out = L.map((l) => {
        const q = l && typeof l === 'object' ? l : {}, one = dirOf(q.directionToFollow), go = list(q.directionsToFollow);
        if (one && go.indexOf(one) < 0) go.unshift(one);
        const h = q.isHighlighted !== undefined ? q.isHighlighted : q.highlight;
        return { go, more: list(q.otherDirections).filter((d) => go.indexOf(d) < 0), on: h === true || (go.length > 0 && h !== false && h !== 0) };
    });
    if (!out.some((l) => l.on) || !out.some((l) => l.go.length || l.more.length)) return null;
    if (out.length <= 8) return out;
    // more than fit: eight round the ones to take
    const on = out.map((l, i) => (l.on ? i : -1)).filter((i) => i >= 0), mid = (on[0] + on[on.length - 1]) / 2, from = Math.max(0, Math.min(out.length - 8, Math.round(mid - 3.5)));
    return out.slice(from, from + 8);
}

/* ---------- drawing ---------- */
const WHITE = [255, 255, 255, 255], SOFT = [255, 255, 255, 190], COL = { green: [64, 224, 100, 255], yellow: [255, 178, 30, 255], red: [255, 92, 80, 255] };
const fit = (cv, s, size, w, o) => { s = String(s || ''); if (cv.textWidth(s, size, o) <= w) return s; while (s.length > 1 && cv.textWidth(s + '…', size, o) > w) s = s.slice(0, -1); return s.replace(/\s+$/, '') + '…'; };
/** a line through points, round and smooth, alpha a */
function stroke(cv, P, w, c) {
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    P.forEach((p) => { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); });
    for (let y = Math.floor(y0 - w); y <= y1 + w; y++) for (let x = Math.floor(x0 - w); x <= x1 + w; x++) {
        let d = 1e9;
        for (let i = 1; i < P.length; i++) { const a = P[i - 1], b = P[i], vx = b[0] - a[0], vy = b[1] - a[1], n = vx * vx + vy * vy, t = n ? Math.max(0, Math.min(1, ((x + 0.5 - a[0]) * vx + (y + 0.5 - a[1]) * vy) / n)) : 0; d = Math.min(d, Math.hypot(x + 0.5 - a[0] - vx * t, y + 0.5 - a[1] - vy * t)); }
        const k = Math.max(0, Math.min(1, w / 2 - d + 0.5));
        if (k > 0 && x >= 0 && y >= 0 && x < cv.w && y < cv.h) cv._blend(x, y, c, k);
    }
}
/** one of a lane's arrows, its foot at x, y + 17 */
function arrow(cv, x, y, dir, c, shift) {
    const a = ANGLE[dir], s = a < 0 ? -1 : 1, o = shift || 0, P = [], W2 = 4.2;
    let tip, ang;
    if (Math.abs(a) === 180) { P.push([x - s * 6, y + 17], [x - s * 6, y - 5]); for (let k = 1; k < 9; k++) P.push([x - s * 6 * Math.cos(Math.PI * k / 9), y - 5 - 7 * Math.sin(Math.PI * k / 9)]); P.push([x + s * 6, y - 5], [x + s * 6, y + 5]); tip = [x + s * 6, y + 6]; ang = Math.PI; }
    else {
        const foot = a === 0 ? x + o : x + o - s * (Math.abs(a) >= 90 ? 6 : 3), t = a * Math.PI / 180, bend = a === 0 ? y - 4 : y + (Math.abs(a) === 135 ? -8 : Math.abs(a) === 90 ? -4 : 1), len = a === 0 ? 11 : Math.abs(a) === 45 ? 17 : 14;
        P.push([foot, y + 17], [foot, bend + 4]);
        for (let k = 1; k <= 5; k++) { const f = k / 5, r = 5; P.push([foot + (1 - Math.cos(t * f)) * r * s * (a === 0 ? 0 : 1), bend + 4 - r * Math.abs(Math.sin(t * f)) * (a === 0 ? k / 5 : 1)]); }
        const l = P[P.length - 1]; tip = [l[0] + Math.sin(t) * len, l[1] - Math.cos(t) * len]; P.push(tip); ang = t;
    }
    stroke(cv, P, W2, c);
    const h = 7.6, q = (d) => [tip[0] + Math.sin(ang + d) * h, tip[1] - Math.cos(ang + d) * h], back = 2.42;
    stroke(cv, [q(back), tip, q(-back)], W2, c);
}
function icon(cv, turn, x, y) {
    const ic = ICONS.icon(turn.kind, turn.exit_deg);
    if (ic) for (let j = 0; j < ICONS.H; j++) for (let i = 0; i < ICONS.W; i++) { const a = ic[j * ICONS.W + i]; if (a) cv._blend(x + i, y + j, WHITE, a / 255); }
    return !!ic;
}
const widthOf = (size) => (size === 'normal' ? W : WT);
/** The words of a size, on nothing: W x HM, their foot at the pill's. m: { size, turn, lanes, eta: look.js parts } */
function draw(m, fonts) {
    const cv = new Canvas(W, HM), B = { font: fonts.bold, literal: true }, M = { font: fonts.med, literal: true }, C = (o) => Object.assign({ align: 'center' }, o);
    cv.clear([0, 0, 0, 0]);
    const t = m.turn, E = (m.eta || []).slice(0, 3), col = (p) => (p.c && COL[p.c]) || WHITE, f = HM;
    const min = E.filter((p) => p.k === 'min')[0], arr = E.filter((p) => p.k === 'arrival')[0] || E.filter((p) => p !== min)[0];
    /** the arrival in short: the time over the minutes, in the traffic's colour (as large as the turn's own words: Aref, Jan 1, "text is small") */
    const brief = (x, y) => {
        if (arr) cv.text(arr.v, x, y, 30, arr === min ? col(arr) : WHITE, C(B));
        if (min && min !== arr) cv.text(min.v + ' ' + (min.label || min.u || ''), x, y + 26, 22, col(min), C(B));
    };
    const line = (x, y, h) => cv.roundRect(x, y, 1.5, h, 0.75, [255, 255, 255, 62]);
    /** the road after the turn, an exit's number before it: "Exit 39  Mayfair Rd", the number in bold (Aref: no sign round it); a little smaller when that makes it fit */
    const roadLine = (x, y, size, end) => {
        const n = t.exit ? 'Exit ' + t.exit : '', road = n && /^exit\b/i.test(t.road) ? '' : t.road, gap = 0.38, wide = (q, z) => (n ? cv.textWidth(n, z, B) + z * gap : 0) + cv.textWidth(q, z, M);
        // (the phone's two lines, "WIS-190 East" and "Capitol Dr", side by side when they fit; else the first, as on the sign)
        const all = road.split('\n').filter(Boolean), brief = (q) => q.replace(/ (North|South|East|West)$/, (w) => w.slice(0, 2)), tries = (all.length > 1 ? [all.join('  '), all[0]] : [road]).concat(n && all.length ? [brief(all[0])] : []);
        let say = tries[tries.length - 1], z0 = size - 2;
        find: for (const q of tries) for (const z of [size, size - 1, size - 2]) if (wide(q, z) <= end - x) { say = q; z0 = z; break find; }
        size = n || all.length > 1 ? z0 : size;
        if (n) { cv.text(n, x, y, size, WHITE, B); x += cv.textWidth(n, size, B) + size * gap; }
        if (say && x + size * 2 < end) cv.text(fit(cv, say, size, end - x, M), x, y, size, n ? [255, 255, 255, 225] : WHITE, M);
    };
    // (close to an exit the arrival leaves its room to the exit's number and road)
    // (drawn in the middle of W, as wide as the size is)
    const w0 = widthOf(m.size), L0 = (W - w0) / 2, R0 = L0 + w0;
    const SIDE = R0 - 116, big = m.size === 'near' && t && t.exit, side = E.length && !big ? SIDE : R0 - 18, mid = (SIDE + R0 - 8) / 2;
    if (m.size === 'near' && t) {
        const z = L0 + (icon(cv, t, L0 + 20, f - 53 - ICONS.H / 2) ? 82 : 26);
        if (t.distance) cv.text(fit(cv, t.distance, 42, side - z - 8, B), z, f - 52, 42, WHITE, B);
        if (t.road || t.exit) roadLine(z, f - (t.distance ? 20 : 43), t.distance ? 25 : 30, side - 8);
        if (E.length && !big) { line(side, f - 83, 60); brief(mid, f - 56); }
        return cv;
    }
    const low = m.size === 'lanes' ? 3 : 0;
    if (m.size === 'lanes' && m.lanes) {
        const L = m.lanes, n = L.length, cw = Math.min(70, (w0 - 36) / n), x0 = W / 2 - n * cw / 2, y = f - HL + 34;
        L.forEach((l, i) => {
            const x = x0 + (i + 0.5) * cw, two = l.go.length + l.more.length > 1, dim = [255, 255, 255, 92];
            if (l.on) cv.roundRect(x - cw / 2 + 3, y - 23, cw - 6, 46, 13, [255, 255, 255, 44]);
            const sh = (d) => (two && ANGLE[d] === 0 ? (l.go.concat(l.more).some((q) => ANGLE[q] > 0) ? -5 : 5) : 0);
            l.more.forEach((d) => arrow(cv, x, y, d, dim, sh(d)));
            l.go.forEach((d) => arrow(cv, x, y, d, l.on ? WHITE : dim, sh(d)));
            if (!l.go.length && !l.more.length) stroke(cv, [[x, y + 12], [x, y - 12]], 4, dim);
        });
        cv.roundRect(L0 + 24, f - HL + 65, w0 - 48, 1, 0.5, [255, 255, 255, 50]);
    }
    if (!t) {
        const cw = (W - 52) / Math.max(1, E.length), sz = E.some((p) => cv.textWidth(p.v, 39, B) > cw - 8) ? 31 : 39;
        E.forEach((p, i) => { const x = 26 + cw * (i + 0.5); cv.text(p.v, x, f - 39, sz, col(p), C(B)); cv.text(p.label || p.u || '', x, f - 15, 20, SOFT, C(M)); });
        return cv;
    }
    const z = L0 + (icon(cv, t, L0 + 20, f - 41 - ICONS.H / 2 + low) ? 77 : 28);
    if (t.distance) cv.text(fit(cv, t.distance, 34, side - z - 6, B), z, f - (t.road || t.exit ? 42 : 29) + low, 34, WHITE, B);
    if (t.road || t.exit) roadLine(z, f - (t.distance ? 16 : 32) + low, t.distance ? 22 : 27, side - 5);
    if (E.length) { line(side, f - 66 + low, 50); brief(mid, f - 44 + low); }
    return cv;
}

/** "350 ft", "0.3 mi", "200 m" in metres, or null */
function metres(s) { const m = /^([\d.,]+)\s*(ft|mi|yd|m|km)\b/i.exec(String(s || '').trim()); if (!m) return null; const n = Number(/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(m[1]) ? m[1].replace(/,/g, '') : m[1].replace(',', '.')); return isFinite(n) ? n * { ft: 0.3048, mi: 1609.34, yd: 0.9144, m: 1, km: 1000 }[m[2].toLowerCase()] : null; }

class NavPill {
    /**
     * o: { cr() -> client, on() -> the setting and nothing in its way, route() -> { eta } or null, mapShown(), foreign(), popup(), fonts(), lanes() -> the car's value, exit(words, metres) -> an exit's number or null, changed(): the strip looks again,
     *      note(line), now, later, readTurn(), readGlass() -> Buffer or null, tool() -> true when Maps on cluster has the glass, own(on) }
     */
    constructor(o) {
        this.o = o; this.now = o.now || Date.now; this.later = o.later || setTimeout; this.up = false; this.ref = null; this.size = 'normal'; this.h = 0; this.key = null; this.px = null; this.turn = null; this.turnKey = ''; this.turnAt = 0; this.near = false;
        this.laneV = null; this.laneAt = 0; this.glassAt = 0; this.glassPx = null; this.ownAt = 0; this.timers = []; this.anims = {}; this.told = ''; this.hidden = 0;
    }
    /** the strip's place is this pill's */
    covers() { return this.up; }
    hosting() { return false; }
    status() { /* (nothing of the map is hosted here) */ }
    readTurn() {
        try { const t = this.o.readTurn ? this.o.readTurn() : JSON.parse(fs.readFileSync(TURN, 'utf8')); return t && t.kind && t.kind !== 'none' ? { kind: String(t.kind), exit_deg: Number(t.exit_deg) || 0, distance: String(t.distance || '').trim(), road: String(t.road || '').trim().replace(/\s*\n\s*/g, '\n'), exit: /^\d{1,4}[A-Z]?([-\/][A-Z])?$/.test(t.exit) ? t.exit : '', text: String(t.text || '') } : null; } catch (e) { return null; }
    }
    tool() {
        if (this.o.tool) return this.o.tool();
        if (this.toolAt && this.now() - this.toolAt < 30000) return this.toolOk;
        this.toolAt = this.now();
        try { const v = /(\d+)\.(\d+)\.(\d+)\s*$/.exec(fs.readlinkSync(TOOL)); this.toolOk = !!v && (Number(v[1]) > 0 || Number(v[2]) > 21 || (Number(v[2]) === 21 && Number(v[3]) >= 13)); } catch (e) { this.toolOk = fs.existsSync(GLASS); }
        return this.toolOk;
    }
    /** Maps on cluster is told that the directions are shown here (a file kept fresh); not any more: taken away, its own card comes back. */
    own(on) {
        if (this.o.own) { if (on !== this.owned) this.o.own(on); this.owned = on; return; }
        const t = this.now();
        if (on && t - this.ownAt >= OWN_MS) {
            this.ownAt = t;
            try { const d = new Date(); fs.utimesSync(OWN, d, d); } catch (e) { try { fs.writeFileSync(OWN, '1\n', { mode: 0o644, flag: 'wx' }); } catch (e2) { try { fs.unlinkSync(OWN); } catch (e3) { /* another's */ } } }
        } else if (!on && this.ownAt) { this.ownAt = 0; try { fs.unlinkSync(OWN); } catch (e) { /* gone */ } }
    }
    _make() {
        const cr = this.o.cr();
        if (this.ref && this.cr === cr) return true;
        this.cr = cr; this.px = null; this.key = null; this.glassPx = null; this.anims = {};
        this.map = cr.asset({ target: 'panel', format: 'rgba8', w: GW, h: GH, sampling: 'bilinear' });
        this.txt = cr.asset({ target: 'panel', format: 'rgba8', w: W, h: HM, sampling: 'bilinear' });
        this.ref = this.map && this.txt ? cr.effect({ target: 'panel', klass: 'content', z: 27, x: RECT.x, y: RECT.y, w: RECT.w, h: RECT.h, fs: FS, visible: false }) : 0;
        if (!this.ref) return false;
        cr.bind(this.ref, 'u_map', this.map); cr.bind(this.ref, 'u_txt', this.txt);
        [['u_h', HN], ['u_w', W], ['u_a', 0], ['u_t', 1], ['u_on', 0]].forEach((x) => cr.uniform(this.ref, x[0], [x[1]]));
        cr.pixels(this.map, null, Buffer.alloc(GW * GH * 4, 255));
        this.h = HN;
        return true;
    }
    /** uniform name from its value now to v in ms, played by the cluster itself; set outright after it, so a lost animation never leaves it halfway */
    _to(name, from, v, ms, wait) {
        const cr = this.cr, A = this.anims, was = A[name], t = this.now();
        // (one still on its way goes on from where it is: no jump)
        if (was && was.from !== undefined && t < was.at + was.wait + was.ms) { const k = Math.max(0, (t - was.at - was.wait) / was.ms); from = Math.round((was.from + (was.v - was.from) * k * k * (3 - 2 * k)) * 1000) / 1000; }
        const run = A[name] = { v, at: t, from, ms, wait: wait || 0 };
        if (was && was.id) { try { cr.stop(this.ref, was.id); } catch (e) { /* over */ } }
        try { run.id = cr.animate ? cr.animate(this.ref, { property: 'uniform', name, interp: 'ease_in_out', keys: '0:' + from + (wait ? ' ' + wait + ':' + from : '') + ' ' + ((wait || 0) + ms) + ':' + v }) : 0; } catch (e) { run.id = 0; }
        this.later(() => { if (A[name] !== run || !this.ref) return; try { if (run.id) cr.stop(this.ref, run.id); cr.uniform(this.ref, name, [v]); } catch (e) { /* gone */ } }, (wait || 0) + ms + 60);
    }
    /** uniform name to v at once: an animation of it is ended first (one left running holds its last value over anything set) */
    _set(name, v) { const was = this.anims[name]; this.anims[name] = null; if (was && was.id) { try { this.cr.stop(this.ref, was.id); } catch (e) { /* over */ } } this.cr.uniform(this.ref, name, [v]); }
    _glass() {
        const t = this.now();
        if (t - this.glassAt < GLASS_MS - 5) return;
        this.glassAt = t;
        let b = null;
        try { b = this.o.readGlass ? this.o.readGlass() : fs.readFileSync(GLASS); } catch (e) { /* not written yet */ }
        if (!b || b.length !== GW * GH * 4) { if (this.glassPx) { this.glassPx = null; this.cr.uniform(this.ref, 'u_on', [0]); } return; }
        if (this.glassPx && this.glassPx.equals(b)) return;
        if (!this.glassPx) this.cr.uniform(this.ref, 'u_on', [1]);
        this.glassPx = b; this.cr.pixels(this.map, null, b);
    }
    /** what the pill says now: { size, turn, lanes, eta } */
    model(eta) {
        const t = this.now(), tn = this.readTurn(), key = tn ? tn.kind + '|' + tn.road + '|' + (tn.exit || '') : '';
        const v = this.o.lanes ? this.o.lanes() : null;
        if (v !== this.laneV) { this.laneV = v; this.laneAt = t; }
        // another turn than the lanes were for: they go, unless they came with it
        if (key !== this.turnKey) { this.turnKey = key; this.near = false; if (t - this.laneAt > 1000) this.laneOld = this.laneV; }
        const m = tn ? metres(tn.distance) : null;
        // the exit's number, which the phone does not send: looked up once a second till it is sure, then kept for this turn
        if (key !== this.exitKey) { this.exitKey = key; this.exitNo = null; this.exitAt = 0; }
        if (tn && !tn.exit && /^(exit|keep)_/.test(tn.kind) && m !== null && this.o.exit) {
            if (!this.exitNo && t - this.exitAt >= 1000) { this.exitAt = t; try { this.exitNo = this.o.exit(tn.text || tn.road, m) || null; } catch (e) { this.exitNo = null; } if (this.exitNo) this.o.note('nav pill: exit ' + this.exitNo + ' (looked up, ' + tn.distance + ' before it)'); }
            if (this.exitNo) tn.exit = this.exitNo;
        }
        this.near = m !== null && (this.near ? m <= NEAR_OUT_M : m <= NEAR_M);
        const L = tn && this.laneV !== this.laneOld ? lanes(this.laneV) : null;
        this.turn = tn;
        // (Aref, Jan 1: a distance alone, no road with it, was too big: it keeps the low pill and its size)
        return { size: L ? 'lanes' : this.near && tn.road ? 'near' : 'normal', turn: tn, lanes: L, eta: eta || [] };
    }
    _words(d) {
        const b = Buffer.from(d.d.buffer, d.d.byteOffset, d.d.length), was = this.px;
        this.px = Buffer.from(b);
        if (!was) { this.cr.pixels(this.txt, null, this.px); return; }
        let x0 = W, y0 = HM, x1 = -1, y1 = -1;
        for (let y = 0; y < HM; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (b.readUInt32LE(i) !== was.readUInt32LE(i)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; y1 = y; } }
        if (x1 < 0) return;
        const w = x1 - x0 + 1, h = y1 - y0 + 1, out = Buffer.alloc(w * h * 4);
        for (let y = 0; y < h; y++) b.copy(out, y * w * 4, ((y0 + y) * W + x0) * 4, ((y0 + y) * W + x0 + w) * 4);
        this.cr.pixels(this.txt, [{ x: x0, y: y0, w, h }], out);
    }
    _paint(eta, still) {
        const m = this.model(eta), key = JSON.stringify(m);
        if (key === this.key) return;
        this.key = key;
        const h = { normal: HN, near: HT, lanes: HL }[m.size];
        // (while the words change for another size, the newest wait their turn: an older model must not be drawn over them)
        if (!still && this.turning && h === this.h && m.size === this.size) { this.next = m; return; }
        if (still || (h === this.h && m.size === this.size)) { this.size = m.size; if (still || h !== this.h) { this.h = h; this._set('u_h', h); this._set('u_w', widthOf(m.size)); } this._words(draw(m, this.o.fonts())); return; }
        // another size: the words go, the glass grows or shrinks, the new words come (whatever is newest by then)
        const from = this.h, wide = widthOf(this.size); this.size = m.size; this.h = h;
        // (as it grows it is narrower first, as it shrinks wider last: never over the tips of BMW's line)
        this._to('u_h', from, h, GROW_MS, 40);
        if (widthOf(m.size) !== wide) this._to('u_w', wide, widthOf(m.size), h > from ? 130 : 150, h > from ? 0 : 40 + GROW_MS - 90);
        this._to('u_t', 1, 0, 90);
        this.next = m;
        if (this.turning) return;
        this.turning = true; const round = this.round;
        this.later(() => { if (round !== this.round) return; this.turning = false; if (!this.ref || !this.next) return; try { this._words(draw(this.next, this.o.fonts())); this.next = null; this._to('u_t', 0, 1, 170, 30); } catch (e) { this.o.note('nav pill: ' + e.message); } }, 130);
    }
    _show(eta, quick) {
        if (!this._make()) return;
        this.up = true; this.key = null; this.next = null; this.turning = false; this.round = (this.round || 0) + 1;
        this._set('u_t', 1); this._paint(eta, true); this.glassAt = 0; this._glass();
        this.cr.set(this.ref, { visible: true });
        this._to('u_a', 0, 1, quick ? IN_MS - 60 : IN_MS);
        this.o.note('nav pill: on' + (this.turn ? '' : ', no turn known')); if (this.o.changed) this.o.changed();
        this._loop();
    }
    _hide(why) {
        this.up = false; const at = this.hidden = this.now();
        try { this._to('u_a', 1, 0, OUT_MS); } catch (e) { /* the client went */ }
        this.later(() => { if (!this.up && this.hidden === at && this.ref) { try { this.cr.set(this.ref, { visible: false }); } catch (e) { /* gone */ } } }, OUT_MS + 80);
        this.o.note('nav pill: off (' + why + ')'); if (this.o.changed) this.o.changed();
    }
    /** while it is up: the glass follows the map, the words the newest numbers */
    _loop() {
        if (this.timer) return;
        // (the glass with each picture of the map, about 20 a second: at 8 it trailed the map, Aref, Jan 1; the words and the rest 8 times a second)
        this.timer = this.later(() => {
            this.timer = null; if (!this.up) return;
            try { if (this.now() - (this.tickAt || 0) >= MAP_MS) this.tick(); else this._glass(); } catch (e) { this.o.note('nav pill: ' + e.message); }
            if (this.up) this._loop();
        }, GLASS_MS);
    }
    tick() {
        if (this.busy) return;
        this.busy = true; this.tickAt = this.now();
        try {
            const cr = this.o.cr(), on = !!this.o.on(), ok = on && this.tool();
            const able = ok && cr && cr.ready && cr.effect && cr.asset && cr.bind, r = able ? this.o.route() : null, pop = !!this.o.popup(), foreign = !!this.o.foreign(), map = !!this.o.mapShown();
            // the map tool's own card stays away while the directions are ours; should the phone guide and no pill can come (no arrival numbers, no cluster tool) for 10 s, it is back
            const stuck = ok && !this.up && (!able || !r) && !!this.readTurn();
            if (!stuck) this.stuckAt = 0; else if (!this.stuckAt) this.stuckAt = this.now();
            this.own(ok && !(stuck && this.now() - this.stuckAt > 10000));
            if (this.up && this.cr !== cr) { this.up = false; this.ref = null; }
            const why = !on ? 'switched off' : !ok ? 'Maps on cluster 0.21.13 or newer is missing' : !able ? 'the cluster tool is not there' : !r ? 'no route' : foreign ? 'another app\'s cluster' : pop ? 'a BMW pop-up' : !map ? 'the map is not shown' : '';
            if (this.up) { if (why) this._hide(why); else { this._paint(r.eta); this._glass(); } }
            else if (!why) this._show(r.eta, this.last === 'a BMW pop-up');
            this.last = why;
        } finally { this.busy = false; }
    }
}
/** The installed app's id, the owner of its layouts: 'aref_hub' inside Car Hub, 'aref_eta' alone. */
function ownerId(dir) {
    let d = dir || __dirname;
    for (let i = 0; i < 4; i++) { try { const n = JSON.parse(fs.readFileSync(path.join(d, 'package.json'), 'utf8')).name; if (/^[a-z0-9][a-z0-9._-]{0,63}$/.test(n)) return n; } catch (e) { /* not here */ } const up = path.dirname(d); if (up === d) break; d = up; }
    return 'aref_eta';
}
module.exports = { NavPill, ownerId, draw, lanes, metres, widthOf, W, HM, HN, HT, HL, RECT, FS, PAD, GW, GH };
