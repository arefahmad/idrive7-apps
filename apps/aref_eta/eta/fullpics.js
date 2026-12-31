'use strict';
/**
 * fullpics.js - what ETA Bar draws itself over the full map (Dec 30, Aref: "full screen, from end to end"): the map covers BMW's gauges
 * up to the rings, so BMW's numbers on both rings are drawn again (digits.js), and the speed is a large digital readout, since the
 * needles are hidden. All of it is ONE atlas picture (one asset: the renderer lets a client have 16, and ETA Bar's other parts use 5) that
 * a layer each samples a part of; the speed changes with one uniform (4 numbers), never a picture. (Dec 30: it was an asset a number, and
 * the renderer refused them: 'too many assets'.)
 */
const D = require('./digits');
const { Canvas } = require('./kit/canvas');
const fonts = require('./kit/fonts');

const MARGIN = 7;               // room round a number for its dark edge
const INSIDE = 0.72;            // how dark the insides of BMW's numbers are (as slot.js)
const EDGE = 0.7;               // the dark edge's strength, so a number reads on a light map
const NAMES = ['80', '60', '40', '20', '0', 'Power %'];
const SPEED_AT = { x: 420, y: 330 };
const SPEED_PAD = 10, SPEED_TRIM = 6;      // (trim: how much of each cell's room the neighbour may take, so two digits stand close)

/** A generator run to its end (digits.over yields every few rows for the slow path; here the pieces are small). */
function drain(g) { for (;;) { const s = g.next(); if (s.done) return s.value; } }

/**
 * The numbers and labels of BMW's gauges that lie in the map's area, each as { name, x, y, w, h, rgba }: straight alpha,
 * the number white, with its soft dark edge and the darker insides of its closed shapes. minBottom: a number whose lower edge is
 * above this is left to BMW's own (it lies over the dark above the map, where the map's flat top is).
 */
function numberItems(minBottom) {
    const all = D.numbers().map((n, i) => Object.assign({ name: NAMES[i] }, n)).concat(D.extraNumbers(), D.leftNumbers());
    const out = [];
    all.forEach((n) => {
        if (n.y + n.h <= minBottom) return;
        const W = n.w + 2 * MARGIN, H = n.h + 2 * MARGIN, x0 = n.x - MARGIN, y0 = n.y - MARGIN;
        const N = drain(D.over(W, H, x0, y0, W, H, [n])), rgba = Buffer.alloc(W * H * 4), inside = n.name === 'mph' ? 0 : INSIDE,
            ink = D.tint(n.name === 'mph' ? D.LABEL : n.ink || (/^(OFF|0)$|(^|\D)0$/.test(n.name) ? D.LIT : D.INK));      // (Dec 31: BMW's gray, its 0 and OFF brighter: digits.js)
        for (let i = 0; i < W * H; i++) {
            const num = N.num[i], edge = Math.max(EDGE * N.edge[i], inside * N.dark[i]);
            const a = num + edge * (1 - num);
            if (a <= 0.003) continue;
            for (let q = 0; q < 3; q++) rgba[i * 4 + q] = Math.round(ink[q] * num / a);
            rgba[i * 4 + 3] = Math.round(255 * a);
        }
        out.push({ name: n.name, x: x0, y: y0, w: W, h: H, rgba: rgba });
    });
    return out;
}

/**
 * The digits 0-9 side by side, white with a soft dark edge (Inter Display Bold, smooth: speeddigits.js), and the layer's rect for 3 of them
 * centred on SPEED_AT. (Dec 30: the car's own squared digits exist only for 0 2 4 6 8 and 1 here; the baked 'num' font is thin and condensed.)
 */
function speedAtlas() {
    const g = require('./speeddigits').digits(), cw = g.cw + 2 * SPEED_PAD, ch = g.ch + 2 * SPEED_PAD, W = cw * 10, rgba = Buffer.alloc(W * ch * 4);
    const rings = [[6, 12, 0.07], [4, 12, 0.11], [2, 8, 0.2]], offs = [];
    rings.forEach((r) => { for (let k = 0; k < r[1]; k++) offs.push([Math.round(r[0] * Math.cos(k * 2 * Math.PI / r[1])), Math.round(r[0] * Math.sin(k * 2 * Math.PI / r[1])), r[2]]); });
    for (let d = 0; d < 10; d++) {
        const A = (x, y) => (x < 0 || y < 0 || x >= g.cw || y >= g.ch ? 0 : g.a[y * g.cw * 10 + d * g.cw + x] / 255);
        for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
            const sx = x - SPEED_PAD, sy = y - SPEED_PAD, a = A(sx, sy);
            let clear = 1;
            for (let i = 0; i < offs.length; i++) clear *= 1 - offs[i][2] * A(sx + offs[i][0], sy + offs[i][1]);
            const out = a + (1 - clear) * (1 - a), o = (y * W + d * cw + x) * 4;
            if (out <= 0.002) continue;
            rgba[o] = rgba[o + 1] = rgba[o + 2] = Math.round(255 * a / out); rgba[o + 3] = Math.round(255 * out);
        }
    }
    const pitch = cw - 2 * SPEED_TRIM, w = pitch * 3;
    return { w: W, h: ch, cell: cw, pitch: pitch, trim: SPEED_TRIM / cw, rgba: rgba, rect: { x: Math.round(SPEED_AT.x - w / 2), y: Math.round(SPEED_AT.y - ch / 2), w: w, h: ch } };
}
/** The "mph" under the speed: a third larger than before, light gray, with the same dark edge. */
function speedUnit(speed) {
    const size = 40, f = fonts.get('bold', size, 'mph');
    if (!f) return null;
    const w = Math.ceil(fonts.measure(f, 'mph') * size / f.size) + 2 * SPEED_PAD, h = size + 2 * SPEED_PAD, cv = new Canvas(w, h);
    const put = (dx, dy, c) => cv.text('mph', SPEED_PAD + dx, SPEED_PAD + size - 8 + dy, size, c, { font: 'bold', literal: true });
    [[-2, 0], [2, 0], [0, -2], [0, 2], [-1, -1], [1, 1], [-1, 1], [1, -1]].forEach((o) => put(o[0], o[1], [0, 0, 0, 110]));
    put(0, 0, [228, 230, 235, 255]);
    return { name: 'speed unit', x: Math.round(SPEED_AT.x - w / 2), y: speed.rect.y + speed.rect.h - SPEED_PAD - 6, w: w, h: h, rgba: Buffer.from(cv.d.buffer, cv.d.byteOffset, cv.d.length) };
}

const SLIDE = 8;                // the speed rises this far (px) as it comes in
const ATLAS_W = 1024;

/**
 * Everything in one picture: the speed's digits in a row, then each number and label packed in rows. Returns
 * { w, h, rgba, items: [{ name, x, y, w, h (the layer's rect on the cluster), u: [x, y, w, h] its part of the atlas, 0..1 }],
 *   speed: { rect, u (the digits' row), trim, slide }, unit: { rect, u } }.
 */
function build(minBottom) {
    const items = numberItems(minBottom), sp = speedAtlas();
    if (!sp) return null;
    const un = speedUnit(sp);
    const sl = SLIDE, spRect = { x: sp.rect.x, y: sp.rect.y - sl, w: sp.rect.w, h: sp.rect.h + 2 * sl };
    const tiles = [{ name: '#speed', w: sp.w, h: sp.h, rgba: sp.rgba }];
    if (un) tiles.push({ name: '#unit', w: un.w, h: un.h, rgba: un.rgba });
    items.forEach((it) => tiles.push({ name: it.name, w: it.w, h: it.h, rgba: it.rgba, it: it }));
    // shelves, the tallest first, a pixel of nothing between (the picture is sampled smoothly)
    const order = tiles.slice().sort((a, b) => b.h - a.h || b.w - a.w);
    let x = 0, y = 0, rowH = 0;
    order.forEach((t) => {
        if (x + t.w > ATLAS_W) { x = 0; y += rowH + 1; rowH = 0; }
        t.ax = x; t.ay = y; x += t.w + 1; rowH = Math.max(rowH, t.h);
    });
    const H = y + rowH, rgba = Buffer.alloc(ATLAS_W * H * 4);
    tiles.forEach((t) => { for (let r = 0; r < t.h; r++) t.rgba.copy(rgba, ((t.ay + r) * ATLAS_W + t.ax) * 4, r * t.w * 4, (r + 1) * t.w * 4); });
    const u = (t) => [t.ax / ATLAS_W, t.ay / H, t.w / ATLAS_W, t.h / H];
    const by = {}; tiles.forEach((t) => { by[t.name] = t; });
    const out = { w: ATLAS_W, h: H, rgba: rgba, items: [], speed: { rect: spRect, u: u(by['#speed']), trim: sp.trim, slide: sl / spRect.h }, unit: null };
    // (the unit's layer has the same room to rise in)
    if (un) { const r = { x: un.x, y: un.y - sl, w: un.w, h: un.h + 2 * sl }; out.unit = { rect: r, u: u(by['#unit']), slide: sl / r.h }; out.unitTile = un; }
    items.forEach((it) => out.items.push({ name: it.name, x: it.x, y: it.y, w: it.w, h: it.h, u: u(by[it.name]) }));
    return out;
}

/** The speed's 4 numbers for the layer's u_s: how many digits, then each (the shader centres them). */
function speedUniform(mph) {
    if (mph === null || mph === undefined || !isFinite(mph) || mph < 0) return [0, 0, 0, 0];
    const s = String(Math.min(999, Math.round(mph))), d = s.split('').map(Number);
    return [d.length, d[0], d[1] || 0, d[2] || 0];
}

// The layers sample their part of the atlas (u_r) and show it by u_o, how far open the map is (0-1, animated by the client with the keys of
// the window's own curve): from u_p.x to u_p.y (the map's edge reaching the number, ~150 ms of it) it fades in; u_p.z (px / layer height)
// is how far below its place it starts and rises from, u_p.w the room above and below its picture in the layer for that. highp: the last numbers come in over 0.002 of it.
const NUM_FS = 'precision highp float;varying vec2 v_uv;uniform sampler2D u_pic;uniform vec4 u_r;uniform vec4 u_p;uniform float u_o;void main(){'
    + 'float a=clamp((u_o-u_p.x)/(u_p.y-u_p.x),0.0,1.0);a=a*a*(3.0-2.0*a);vec2 q=vec2(v_uv.x,v_uv.y-(1.0-a)*u_p.z);'
    + 'float yy=(q.y-u_p.w)/(1.0-2.0*u_p.w);'
    + 'if(a<=0.0||yy<0.0||yy>1.0){gl_FragColor=vec4(0.0);return;}'
    + 'vec4 c=texture2D(u_pic,u_r.xy+vec2(q.x,yy)*u_r.zw);gl_FragColor=vec4(c.rgb,c.a*a);}';
// the speed: the same, picking the digits of u_s from the atlas row, centred
const SPEED_FS = 'precision highp float;varying vec2 v_uv;uniform sampler2D u_pic;uniform vec4 u_r;uniform vec4 u_p;uniform vec4 u_s;uniform float u_t;uniform float u_o;void main(){'
    + 'float a=clamp((u_o-u_p.x)/(u_p.y-u_p.x),0.0,1.0);a=a*a*(3.0-2.0*a);vec2 q=vec2(v_uv.x,v_uv.y-(1.0-a)*u_p.z);'
    + 'float yy=(q.y-u_p.w)/(1.0-2.0*u_p.w);'
    + 'float n=u_s.x;float x=q.x*3.0-(3.0-n)*0.5;float i=floor(x);'
    + 'if(a<=0.0||n<0.5||x<0.0||i>=n||yy<0.0||yy>1.0){gl_FragColor=vec4(0.0);return;}'
    + 'float d=i<0.5?u_s.y:(i<1.5?u_s.z:u_s.w);'
    + 'vec4 c=texture2D(u_pic,u_r.xy+vec2((d+u_t+fract(x)*(1.0-2.0*u_t))/10.0*u_r.z,yy*u_r.w));gl_FragColor=vec4(c.rgb,c.a*a);}';

module.exports = { numberItems, speedAtlas, speedUnit, speedUniform, build, NUM_FS, SPEED_FS, SPEED_AT, MARGIN, SLIDE };
