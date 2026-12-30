'use strict';
/**
 * fullpics.js - what ETA Bar draws itself over the full map (Dec 30, Aref: "full screen, from end to end"): the map covers BMW's gauges
 * up to the rings, so BMW's numbers on both rings are drawn again (digits.js), and the speed is a large digital readout, since the
 * needles are hidden. All of it is made once, as small pictures; the speed changes with one uniform (4 numbers), never a picture.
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
        const N = drain(D.over(W, H, x0, y0, W, H, [n])), rgba = Buffer.alloc(W * H * 4), ink = n.name === 'mph' ? 205 : 238, inside = n.name === 'mph' ? 0 : INSIDE;
        for (let i = 0; i < W * H; i++) {
            const num = N.num[i], edge = Math.max(EDGE * N.edge[i], inside * N.dark[i]);
            const a = num + edge * (1 - num);
            if (a <= 0.003) continue;
            rgba[i * 4] = rgba[i * 4 + 1] = Math.round(ink * num / a); rgba[i * 4 + 2] = Math.min(255, Math.round(ink * num / a) + (num ? 3 : 0));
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

/** The speed's 4 numbers for the layer's u_s: how many digits, then each (the shader centres them). */
function speedUniform(mph) {
    if (mph === null || mph === undefined || !isFinite(mph) || mph < 0) return [0, 0, 0, 0];
    const s = String(Math.min(999, Math.round(mph))), d = s.split('').map(Number);
    return [d.length, d[0], d[1] || 0, d[2] || 0];
}

// both effects take a straight-alpha picture; the speed's shader picks the digits of u_s from the atlas, centred
const NUM_FS = 'precision mediump float;varying vec2 v_uv;uniform sampler2D u_pic;uniform float u_a;void main(){vec4 c=texture2D(u_pic,v_uv);gl_FragColor=vec4(c.rgb,c.a*u_a);}';
const SPEED_FS = 'precision mediump float;varying vec2 v_uv;uniform sampler2D u_pic;uniform vec4 u_s;uniform float u_t;uniform float u_a;void main(){'
    + 'float n=u_s.x;float x=v_uv.x*3.0-(3.0-n)*0.5;float i=floor(x);'
    + 'if(n<0.5||x<0.0||i>=n){gl_FragColor=vec4(0.0);return;}'
    + 'float d=i<0.5?u_s.y:(i<1.5?u_s.z:u_s.w);'
    + 'vec4 c=texture2D(u_pic,vec2((d+u_t+fract(x)*(1.0-2.0*u_t))/10.0,v_uv.y));gl_FragColor=vec4(c.rgb,c.a*u_a);}';

module.exports = { numberItems, speedAtlas, speedUnit, speedUniform, NUM_FS, SPEED_FS, SPEED_AT, MARGIN };
