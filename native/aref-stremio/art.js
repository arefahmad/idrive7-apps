'use strict';
// SPDX-License-Identifier: GPL-3.0-or-later
/**
 * art.js - a poster from the Stremio (a JPEG, WebP or PNG) made into the pixels the app draws: decoded, scaled smoothly to
 * cover exactly w x h (what hangs over is cut off evenly), opaque RGBA. Done here, in the client, so the app's own
 * process only copies pixels to the renderer and its screen never waits for a decoder.
 *
 *   const { cover } = require('./art');
 *   const rgba = cover(jpegBytes, 176, 264);     // Buffer, w * h * 4; throws when it is no picture
 *
 * Plain Node 8.
 */
let jpeg = null;

/* WebP (most of Stremio's posters) and PNG: libwebp and lodepng compiled to WebAssembly, as @cwasm/webp 0.1.5 and @cwasm/lodepng 0.1.9 ship them (MIT,
 * Linus Unneback; libwebp BSD-3-Clause, lodepng zlib), called as their index.js does. They can reach nothing but the bytes handed to them. */
const wasm = {};
function load(name) {
    if (!wasm[name]) {
        const no = () => { throw new Error('not available'); };
        wasm[name] = new WebAssembly.Instance(new WebAssembly.Module(require('fs').readFileSync(require('path').join(__dirname, name + '.wasm'))), { wasi_snapshot_preview1: { fd_close: no, fd_seek: no, fd_write: no } }).exports;
    }
    return wasm[name];
}
function byWasm(bytes, png) {
    const x = load(png ? 'lodepng' : 'webp'), input = x.malloc(bytes.length), meta = x.malloc(12);
    let out = 0;
    try {
        new Uint8Array(x.memory.buffer, input, bytes.length).set(bytes);
        let w, h;
        if (png) {
            const err = x.lodepng_decode32(meta, meta + 4, meta + 8, input, bytes.length), m = new Uint32Array(x.memory.buffer, meta, 3);
            out = m[0]; w = m[1]; h = m[2];
            if (err) throw new Error('not a readable PNG');
        } else {
            out = x.WebPDecodeRGBA(input, bytes.length, meta, meta + 4);
            const m = new Uint32Array(x.memory.buffer, meta, 2); w = m[0]; h = m[1];
            if (!out) throw new Error('not a readable WebP');
        }
        const d = Buffer.from(new Uint8Array(x.memory.buffer, out, w * h * 4));       // (a copy)
        // see-through parts go over black, the page: their hidden colour must not show
        for (let i = 3; i < d.length; i += 4) { const k = d[i]; if (k !== 255) { d[i - 3] = d[i - 3] * k / 255; d[i - 2] = d[i - 2] * k / 255; d[i - 1] = d[i - 1] * k / 255; } }
        return { w, h, d };
    } finally { x.free(input); x.free(meta); if (out) x.free(out); }
}
/** a PNG's or WebP's size from its header: none over 6 megapixels is opened */
function size(b) {
    if (b[0] === 0x89) return [b.readUInt32BE(16), b.readUInt32BE(20)];
    const k = b.toString('latin1', 12, 16);
    return k === 'VP8X' ? [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)] : k === 'VP8L' ? [1 + (b.readUInt32LE(21) & 0x3fff), 1 + ((b.readUInt32LE(21) >>> 14) & 0x3fff)] : [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}
function decode(bytes) {
    if (!bytes || bytes.length < 32) throw new Error('not a picture');
    const png = bytes.readUInt32BE(0) === 0x89504e47, webp = bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
    if (png || webp) { const q = size(bytes); if (!(q[0] * q[1] > 0) || q[0] * q[1] > 6e6) throw new Error('a picture too large'); return byWasm(bytes, png); }
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error('not a JPEG, WebP or PNG');
    if (!jpeg) jpeg = require('./jpeg_decoder');
    const j = jpeg(bytes, { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 6, maxMemoryUsageInMB: 96 });
    if (!j || !j.width || !j.height) throw new Error('an empty picture');
    return { w: j.width, h: j.height, d: j.data };
}

/** p scaled to cover bw x bh (each pixel the mean of the source pixels under it), cropped evenly */
function scaleCover(p, bw, bh) {
    const s = Math.max(bw / p.w, bh / p.h), inv = 1 / s;
    const ox = (p.w * s - bw) / 2, oy = (p.h * s - bh) / 2;
    const out = Buffer.alloc(bw * bh * 4);
    const x0 = new Int32Array(bw), x1 = new Int32Array(bw);
    for (let x = 0; x < bw; x++) {
        x0[x] = Math.min(p.w - 1, Math.max(0, Math.floor((x + ox) * inv)));
        x1[x] = Math.min(p.w, Math.max(x0[x] + 1, Math.floor((x + ox + 1) * inv)));
    }
    for (let y = 0; y < bh; y++) {
        const sy0 = Math.min(p.h - 1, Math.max(0, Math.floor((y + oy) * inv)));
        const sy1 = Math.min(p.h, Math.max(sy0 + 1, Math.floor((y + oy + 1) * inv)));
        for (let x = 0; x < bw; x++) {
            let r = 0, g = 0, b = 0, k = 0;
            for (let yy = sy0; yy < sy1; yy++) {
                let i = (yy * p.w + x0[x]) * 4;
                for (let xx = x0[x]; xx < x1[x]; xx++, i += 4) { r += p.d[i]; g += p.d[i + 1]; b += p.d[i + 2]; k++; }
            }
            const d = (y * bw + x) * 4;
            out[d] = (r / k + 0.5) | 0; out[d + 1] = (g / k + 0.5) | 0; out[d + 2] = (b / k + 0.5) | 0; out[d + 3] = 255;
        }
    }
    return out;
}

function cover(bytes, w, h) { return scaleCover(decode(bytes), w, h); }

module.exports = { cover, decode, scaleCover };
