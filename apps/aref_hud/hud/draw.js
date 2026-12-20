'use strict';
/**
 * draw.js - the HUD picture (W x H, RGBA; black and clear show nothing on the head-up display, so everything is
 * drawn bright on nothing). Pure: what to show in, pixels out.
 *
 *   frame({ top, rows, mix })
 *     top   the engine part or null: { kind: 'warm', rpm, limit, redline, oilText } (the rev bar while the engine
 *           warms: the limit marker climbs with the oil) or { kind: 'ready' } ("Warmed up", once)
 *     rows  the info or null: [{ label, text, f (0-1 bar or null), tone ('ok' | 'warn' | 'off') }]
 *     mix   0-1: how far the two have made room for each other (0: the top alone, full size; 1: the top moved up
 *           and made smaller, the info as one line of chips under it). The app eases it, so they slide.
 *   warm(o), ready(), parked(rows)   the single views (frame with only one part)
 */
const { Canvas, withAlpha } = require('./kit/canvas');

const W = 470, H = 133;            // the part of the HUD clear of BMW's own content in every view (measured on a G20/G22)
const C = { white: '#ffffff', dim: '#ffffffaa', track: '#ffffff40', green: '#22c55e', amber: '#f59e0b', red: '#ef4444' };
const B = { font: 'bold' }, M = { font: 'label' };
/** the app's own fonts (Inter) once registered */
function setFonts(bold, med) { B.font = bold; M.font = med; }
const lerp = (a, b, t) => a + (b - a) * t;
const A = (c, a) => withAlpha(c, a * (c.length === 9 ? parseInt(c.slice(7), 16) / 255 : 1));
const tone = (t) => (t === 'warn' ? C.amber : t === 'off' ? C.dim : C.green);

/** The rev bar part; t: 0 full size, 1 small at the top (to make room for the info). */
function drawWarm(cv, o, t) {
    const x = 20, w = W - 40, max = Math.max(o.redline, 1000);
    const ty = lerp(40, 26, t), ts = lerp(30, 22, t), y = lerp(78, 40, t), h = lerp(16, 10, t);
    // 'Warming up 52%' and, at the right, the oil and the time left (Aref, Dec 1: how far along it is)
    const tw = cv.textWidth('Warming up', ts, B);
    cv.text('Warming up', x, ty, ts, C.white, B);
    if (o.pct !== undefined) cv.text(o.pct + '%', x + tw + 12, ty, ts, C.green, B);
    const info = [o.oilText || '', o.eta || ''].filter(Boolean).join('  \u00b7  ');
    // full size: the oil and time left under the bar (the title's line is full); made smaller: at the right
    if (t < 0.5) cv.text(info, x, lerp(78, 40, t) + lerp(16, 10, t) + 30, 20, A(C.dim, 1 - t * 2), M);
    else cv.text(info, W - 20, ty, 18, A(C.dim, (t - 0.5) * 2), Object.assign({ align: 'right' }, M));
    cv.roundRect(x, y, w, h, h / 2, C.track);
    const f = Math.max(0, Math.min(1, o.rpm / max)), lim = Math.max(0, Math.min(1, o.limit / max));
    const col = o.rpm > o.limit ? C.red : o.rpm > o.limit * 0.85 ? C.amber : C.green;
    // (o.noFill, Dec 20: the HUD draws the fill itself, a shader layer over this picture, moved 25 times a second)
    if (f > 0 && !o.noFill) cv.roundRect(x, y, Math.max(h, w * f), h, h / 2, col);
    // the limit for now: a bright tick and its number (the number only at full size: no room under it otherwise)
    const lx = x + w * lim, tk = lerp(8, 5, t);
    if (!o.noFill) cv.roundRect(lx - 2, y - tk, 4, h + 2 * tk, 2, C.white);   // (with the shader bar: drawn by it, over the fill)
    if (t < 0.4) cv.text(Math.round(o.limit / 100) / 10 + 'k', Math.max(x + 20, Math.min(W - 40, lx)), y + h + 30, 20, A(C.dim, 1 - t / 0.4), Object.assign({ align: 'center' }, M));
}

function drawReady(cv, t) {
    const cy = lerp(H / 2, 30, t), s = lerp(1, 0.72, t), cx = W / 2 - lerp(0, 40, t);
    cv.circle(cx - 92 * s, cy, 18 * s, C.green);
    cv.line(cx - 101 * s, cy + 1 * s, cx - 94 * s, cy + 8 * s, 4 * s, '#000000');
    cv.line(cx - 94 * s, cy + 8 * s, cx - 82 * s, cy - 7 * s, 4 * s, '#000000');
    cv.text('Warmed up', cx - 62 * s, cy + 11 * s, 32 * s, C.white, B);
}

/** text cut with … to fit w px at size. */
function fitText(cv, text, size, o, w) {
    let t = String(text);
    if (cv.textWidth(t, size, o) <= w) return t;
    while (t.length > 1 && cv.textWidth(t + '…', size, o) > w) t = t.slice(0, -1);
    return t + '…';
}

/** The info as full rows (alone on the HUD). */
function drawRows(cv, rows, a, dy) {
    const rh = 42;
    rows.slice(0, 3).forEach((r, i) => {
        const y = 12 + i * rh + dy, base = y + 28;
        cv.circle(26, y + 19, 6, A(tone(r.tone), a));
        if (r.wide) {
            // a name and what's happening to it (the Store's job): the name as long as fits, a thin bar under the row
            const tw = cv.textWidth(r.text, 22, B);
            cv.text(fitText(cv, r.label, 22, M, W - 16 - tw - 14 - 44), 44, base, 22, A(C.white, a), M);
            cv.text(r.text, W - 16, base, 22, A(C.white, a), Object.assign({ align: 'right' }, B));
            if (r.f !== null && r.f !== undefined) {
                cv.roundRect(44, y + 36, W - 60, 4, 2, A(C.track, a));
                if (r.f > 0) cv.roundRect(44, y + 36, Math.max(4, (W - 60) * r.f), 4, 2, A(C.white, a));
            }
            return;
        }
        cv.text(r.label, 44, base, 22, A(C.dim, a), M);
        if (r.f !== null && r.f !== undefined) {
            const bx = 190, bw = 180;
            cv.roundRect(bx, y + 14, bw, 10, 5, A(C.track, a));
            if (r.f > 0) cv.roundRect(bx, y + 14, Math.max(10, bw * r.f), 10, 5, A(C.white, a));
        }
        cv.text(r.text, W - 16, base, 22, A(C.white, a), Object.assign({ align: 'right' }, B));
    });
}

/** The info as one line of chips under the engine part (a: opacity, dy: slide offset). */
function drawChips(cv, rows, a, dy) {
    const list = rows.slice(0, 3), n = list.length, gap = 8, cw = (W - 24 - gap * (n - 1)) / n, y = 78 + dy, ch = 44;
    list.forEach((r, i) => {
        const x = 12 + i * (cw + gap);
        cv.roundRect(x, y, cw, ch, 12, A('#ffffff', 0.12 * a));
        cv.circle(x + 14, y + 15, 5, A(tone(r.tone), a));
        cv.text(fitText(cv, r.label, 16, M, cw - 32), x + 26, y + 19, 16, A(C.dim, a), M);
        // the value: shortened to fit its chip
        let t = String(r.short || r.text), size = 18;
        while (t.length > 3 && cv.textWidth(t, size, B) > cw - 20) t = t.slice(0, -2) + '…';
        cv.text(t, x + 12, y + 35, size, A(C.white, a), B);
        if (r.f !== null && r.f !== undefined && r.f > 0) cv.roundRect(x + 12, y + ch - 5, Math.max(4, (cw - 24) * r.f), 3, 1.5, A(C.white, a * 0.8));
    });
}

function frame(o) {
    const cv = new Canvas(W, H), t = Math.max(0, Math.min(1, o.mix || 0)), e = t * t * (3 - 2 * t);
    if (o.top && o.top.kind === 'warm') drawWarm(cv, o.top, e);
    else if (o.top && o.top.kind === 'ready') drawReady(cv, e);
    if (o.rows && o.rows.length) {
        if (o.top) { if (e > 0.02) drawChips(cv, o.rows, e, (1 - e) * 40); }
        else drawRows(cv, o.rows, 1, 0);
    }
    return cv;
}

/**
 * The small column beside the HUD map (SW x SH): while another app shows on the HUD (Maps on cluster's map in Sport),
 * the HUD app keeps out of its way and shows the same in a few words: warm-up %, then the info rows as dots and numbers.
 */
const SW = 96, SH = 330;
function side(o) {
    const cv = new Canvas(SW, SH);
    let y = 8;
    if (o.top && o.top.kind === 'warm') {
        cv.text('OIL', SW / 2, y + 18, 16, C.dim, Object.assign({ align: 'center' }, M));
        cv.text((o.top.pct || 0) + '%', SW / 2, y + 56, 34, C.green, Object.assign({ align: 'center' }, B));
        cv.roundRect(12, y + 68, SW - 24, 8, 4, C.track);
        cv.roundRect(12, y + 68, Math.max(8, (SW - 24) * (o.top.pct || 0) / 100), 8, 4, C.green);
        if (o.top.eta) cv.text(o.top.eta, SW / 2, y + 100, 16, C.dim, Object.assign({ align: 'center' }, M));
        y += 118;
    } else if (o.top && o.top.kind === 'ready') {
        cv.circle(SW / 2, y + 28, 18, C.green);
        cv.text('Warm', SW / 2, y + 74, 18, C.white, Object.assign({ align: 'center' }, B));
        y += 96;
    }
    (o.rows || []).slice(0, 3).forEach((r) => {
        if (y > SH - 50) return;
        const short = r.label === 'Wi-Fi' || r.label === 'Network' ? (r.tone === 'off' ? 'off' : 'on') : r.short || r.text;
        cv.circle(SW / 2, y + 10, 6, tone(r.tone));
        // (the narrow strip: the Store's app name as far as it fits)
        cv.text(r.label === 'Network' ? 'Net' : fitText(cv, r.label, 15, M, SW - 8), SW / 2, y + 34, 15, C.dim, Object.assign({ align: 'center' }, M));
        cv.text(String(short).slice(0, 6), SW / 2, y + 58, 20, C.white, Object.assign({ align: 'center' }, B));
        y += 64;
    });
    return cv;
}

const warm = (o) => frame({ top: Object.assign({ kind: 'warm' }, o) });
const ready = () => frame({ top: { kind: 'ready' } });
const parked = (rows) => frame({ rows: rows });

/** Where the rev bar is in the picture at mix t (0-1, eased as frame() eases it), for the HUD's own fill layer. */
function barRect(t) {
    const e = t * t * (3 - 2 * t);
    return { x: 20, y: lerp(78, 40, e), w: W - 40, h: lerp(16, 10, e), tk: lerp(8, 5, e) };
}
const barColour = (rpm, limit) => (rpm > limit ? C.red : rpm > limit * 0.85 ? C.amber : C.green);

module.exports = { frame, side, warm, ready, parked, setFonts, barRect, barColour, W, H, SW, SH };
