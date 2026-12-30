'use strict';
/**
 * digits.js - BMW's own numbers on the right gauge (80 60 40 20 0, Power %), where the music backdrop covers them. The cluster draws
 * our picture over BMW's gauge; in BMW's own music widget the numbers lie on the cover. So the part of each number the cover hides is
 * drawn again on it, in BMW's shape and place (Dec 30, Aref: exactly like BMW; holes round the numbers looked like holes, Dec 16).
 * Traced from his photo of Dec 29, placed by his photos of Dec 30, where our own drawing (its place
 * known) and BMW's numbers show side by side, ~0.3 px (the test grid's labels, read as its lines, put them 4 px to the left).
 * Each: x, y, w, h (cluster px), 4 bits a pixel, zlib, base64.
 */
const zlib = require('zlib');
const NUMS = [
    [1334, 74, 70, 52, 'eNrtlD8sA1Ecx38tVTX1GQxEQtqV4BJjI+66MFRCDSKpgYRJByu1SboYRILFYvEvscoVi8SgiMXSqqRd625AG6J33r/evSsRo4jfcO/9vve53+/33u/eA/gT5kIOLzi7ktzb25iWO5kvhec299XdDVnpZUTLoWZSM7TMAhGGcjoTHnMXAxRZNG0rYsn7IAh3hPDogmIeAYREv+LHSKOomHmAhOgbBPE5kALAKnmDC6PRjQ6OVFQ1nU5fsyjzeNhRZCkcveEISVT2A0L+NhaFIGwhCY54sfJMlSY8e6KI0UOFeQEpUMVnIeZnJG8hGI5ZSILH+x6hswYrUaONDFQTUcSDxxcrSl6MEhOQ13B0PDo2iWe3IlKNUod30SA7SR+4R5FPiWBJbEkPQ0asRBTuEhvbwTpdgzg6GwfoxsOUA3Hr1X9OZ4t2IiO83LexGWVUmsBKiSFxJ8Je8OWXRSTyJVL6Hqln+2zXEuEzUkv5p4jHRliiEEfIol8Rakaoxa5l2ULiHKlsqSlVPSANZci5NBhU5G0him1vAO10HzXN0Ph2g+srxNERcIlHmBTe5UBoQ89qTmOr6L+TAwvDQqZH/JH71BaKa/wGmjvJ4do0LbNOr5zm/mTqKnufvTye7rXuKRSQA4rUZ99diBr826+wD9V3ls0='],
    [1466, 92, 76, 54, 'eNpjYBgF5AAhJSUlQUEBKI9RSdktNTQ0NUQRoYLRpHL1XRA4cxMszBSx59679///v///7/Y0uMYaoAgU/LutwMCQ+x8JTICqYkMW/F/AwHgfmX8RqooHRdUCBmYU/kOoKlkU0QaIqn/v3r17ew/JLDmI4Hsw8UcBrOpnsJGxkqIGmqojJsYuLs7KRiaODAwsQP4jsAwLmqoFSEFHqipmJFWyaKqYsZolixR2+FVhN4sVTdUGolQdjihLX9XeUershE/VX2jIv3utwMCEUxVybDPhdD16bBNWxfQel43/7r27d+f0fQKqrgCTvaJgPFzVZ7S4Qg4vPRJUgVz/GW7jQ6JUXcSjCntIoLsLe/o6AGb5w1U9xmrWFdOUUNeU+WBTQaq+A0NGScgKPVRB2fvff7AqZiD739m7wHB+TyAeMfO2zH/UcgFVFSx9cqOIBoBtRBQvAbCctQ9J8AawJKq5B+e/XQJP6MJZd8EOfXdmZzKouGJU7Zh1DlhO3F5RaohcEgoKmYSVpxoJIJWNxsZGgqNVxJABAOwxdjQ='],
    [1572, 142, 78, 52, 'eNpjYBgFAwEYhZSNlQQFBTDEBYHAxAUsLpK1a8/de+/e3b27IxhNYc7Zu3fvvH8/AcgUP/8fDv4tQlEl8R4ivAFo7v7/SOA7irL6/3BlLMiq/v9AVsUONez/AQYGVtzK/EDOeA8xDaTsb2mIi4uLB5oypvtAgaX1CGUQSRY0ZTJA/m8BO3RlzKjKGOcD+U8YZBFewKqMDeTWAgY9bJZ+R/XALwawMqhPIZIg1jeEnaBQP4RFGRuKMklQaDgwMCB5AZuyfCjPHqHsG9zSrzBVrO/BHkAx7Rum23RBHhDApgzZUsb1EA9AvLAAlzJmoJ1/DWDKJuAKEE4g+xkDTFkDxIwfGMqkgezNwATOwAgK5c3OOAIEFO0nZ+3evXoPKJn8e4VkGhuaaUjgjwAbVtOksCmDBCo7kjJxVGW/GBDK2JBigfU+WtrHroypa/WZ3bt3zygvXwcUfZWI5CIO5DgFZXcBAWisTYCY8TssxSQkrRZZGQNy5EKDFwGIVPYYlzJ2FGUbMZTpQNId63skVX8dMJRJvQOndQaPtfDyaJsTZtHHZByWAmG4VsxauWpme6qTwGiFQAcAAGLRPho='],
    [1664, 217, 78, 52, 'eNpjYBgFlAJBFI6goqCgIJoKYdf08opV01NDIBJMbrPPnL179+6dXcXGAnBFanPu/YeAf2eWAPmaZ9//hwm8mwhTxXL/PwL8App1Hon//zFMmQyy6D8BBlZk/v/vMGX+KMoMGNhRlP2EKYuDuwOijANI/SlNCwkNzUJWxpwGBKGhLs4qQJf/UwArg1jFgqwMDhjvw037hk/ZeTRlIM/8wIyH83BLIcrYsSoDW6rAwImi7CdxylBMExRSUjZSfQ93G8SnbCjKRCI699y9e+/u6v9oylBMY5r7/j0i1A0YuLBbKoUSOcjK2JDj1A5Z1R8BJC/gVgaUx+FTkLJbM1fN7OjoaC9zYECzFEVZIVLgcKEECIqlCUjKcLhNF8gpQFIGCrcv2JUloFn6FZ5CviPnBWRl3HBl7HDrcShDuO0bsqVNxsrGrs6hYWmtEGU/FAWBGV8T3bR3QACLBZDb/t05vfvMmXPoyhAZUAGsDAG+IlsKB38F0JRdgimzRRb9DQlehOkNMGXaaGUB01yEordL4SUSy6zVq1aumt5RXl5eMTMRlCfcyyrP3L377lapsyJyThDAUiYKCZk4Eld8KgsQpUwtiChlLGXEWWtWQpQy1o5AYpQxdbYS5QvLmQ5EeWJVM1Gu85hhQJRxHcUgCgA920hH'],
    [1738, 315, 50, 58, 'eNpjYKAvUBbAFBNUMnYJX9meFhpsbIQkrFK59967d/9B4N+7N8ucYOJW9/+jgDcOEHEmNPH//xsgElzo4v83QiRkMSQuIUn8u7N716pVu8/cR5KQAbGvKoI9IRgH4lyBSOiC2AehLrQDqxJAsGESfmAdAgj2JRQJCNsWlwSKHf4gzmUk+zYiS0C162HoIEkiHknCDpcOsAsvYpHwxyWBGSSEJPxxScQj2xGPpMoflwSKc5E5mHYcxNSNoioeI84vYnEVsh1+GKF7kBiJQ1CJeqR4Btv3IsTVJSQkovw8kg6wxP9379/9gyVqFAlkcBApwaGABUipHQUEQCTY36OJ/4Jma8aos8jCf3cGwrOzUNbZu8D8/Pbu3TunVwShFABCwBJASUnIRBFHoaGEQ5zRCYcEUxIOCRZcEmKJOCTUcUmY45JwT8Dh2nQHHK5NN8Dh2nIFBAcAFJ/yIg=='],
    [1472, 582, 158, 48, 'eNrtlsFrU1kUxs/re0mTunmKUjEuojKImEVABB1SqFIXYgtxwMpAC5EZRZBChYpVLLSbGXAI1JUoBgoVwdaAcRBU+hamtaWau5lpmzTvnv/F79wkbWJS6cAMzCJnkZZ33/ndc7/z3ZMQtaMd/1V03Pz9svw9k/pXcJeYy1EiW0222Kqvr+/6jXP/pDilFY8ShXWyefEkS3y+vXtcmGdPcJ6o33ebFwcMjou7x8V0vMNbJ8quUyvc6vxLxTq6Y7q1VcQ+85lAVekNclSuxcsJnib3B8WpxkyyavnHF1alj/bdfbe+xE1GmWiiSCHRrwVOng6xbPXzwodrAN0HOjCPxwcLUQoq5i+9csSHrHslowe4kSJ1cW9LnLS7i/8m+pFNZicvIlvETug4HcJDfVveW6jiBnyDa9kJ5E3jMyS4rGSO4v81yV5CInBpfu/xCtEwFn0jcI+GdkXKLtF3cHloqwuKl1HdBsThEmrwXUdtut0KhYywHjtfzUhZ3rrD09bglXhrXJg/UoQ/Hbmo/KitSlIpFMqWcNYpojQMO4yNKhHhP89yLsxJ6LDitsQleAZJvWRl0JksivFYux1qg/o5Xlkd4JovArgVOtnj783g/JNNuBncmywnLa9cpU/Ap2pBx230ZEQMGUHtPWZbEw9QFZwX4OVb0rCGOMwr9+ZecRm1FKsiJjgV4Ic86mCnCX3nxvgz4BLbOPvpu7ij8iFO2Wq9CWfiDdksS45aQzGTYb7KMyEcJV1ZzqPsunO5YuIIdIC6jRExr69GyRGvGGiIc3v0KfUxAh0zFdxM1Z/bdtXRGHRIl5tw/pO5x2Z8/SXVARfkxZh2s3nzvh4b/PXClSha0YBLb5q7O9GMq3bMVosGt4aBtjZUpszGMOyPtmzf7fqZtyiTRajf4l5X77wnrQhKr7KlTBEezpTEzsl6Q9VCZI1hySvuVJ3lySUMi2/SPuZZTMtQG+BHRAdeVA1VP/Pg8GkbjWuMPTBBJTIypMyAGWI47rD0E7Nh07XSEDFWO0Xl3bI09/MfnNsR18/LR/Z7ohW6ncOCAAIYMuLKRpyjlkRsDIVvL23XFq4TI6Ag1x8nhjQhNmo9EJ/MUqPvggoS0IlC4Tk14Wq7WuIxPWX6gRod5ct4C+L2wpV0cK5uWloXzKg6epSacVsd635VKLw1Nhgfw+fpn8zTY4O/RHf/veT8Vvf90HfMbf/IaUc72vE/ia+FttVk'],
];
let list = null;
/** [{ x, y, w, h, a: a byte a pixel, 0..15 }] */
function numbers() {
    if (!list) list = NUMS.map((n) => { const b = zlib.inflateSync(Buffer.from(n[4], 'base64')), a = new Uint8Array(n[2] * n[3]); for (let i = 0; i < b.length; i++) { a[i * 2] = b[i] >> 4; a[i * 2 + 1] = b[i] & 15; } return { x: n[0], y: n[1], w: n[2], h: n[3], a: a }; });
    return list;
}
/** The insides of a number's closed shapes (the hole of a 0, a 4, a 6): BMW shades them dark. n's pixels, 1 inside. */
function insides(n) {
    if (n.in) return n.in;
    const out = new Uint8Array(n.w * n.h), todo = [];
    const go = (x, y) => { if (x < 0 || y < 0 || x >= n.w || y >= n.h) return; const i = y * n.w + x; if (out[i] || n.a[i] > 7) return; out[i] = 1; todo.push(i); };
    for (let x = 0; x < n.w; x++) { go(x, 0); go(x, n.h - 1); }
    for (let y = 0; y < n.h; y++) { go(0, y); go(n.w - 1, y); }
    while (todo.length) { const i = todo.pop(), x = i % n.w, y = (i - x) / n.w; go(x + 1, y); go(x - 1, y); go(x, y + 1); go(x, y - 1); }
    n.in = new Float32Array(n.w * n.h);
    for (let i = 0; i < out.length; i++) n.in[i] = out[i] ? 0 : 1;      // (the number itself too: no light line between them)
    return n.in;
}
/** The numbers over a W x H picture of the box (x0, y0, bw, bh in cluster px): the number, its soft dark edge, and its insides, 0..1 a pixel. In steps (it yields every few rows). */
function* over(W, H, x0, y0, bw, bh) {
    const num = new Float32Array(W * H), edge = new Float32Array(W * H), dark = new Float32Array(W * H), kx = W / bw, ky = H / bh;
    for (const n of numbers()) {
        const I = insides(n), ins = (x, y) => (x < 0 || y < 0 || x >= n.w || y >= n.h ? 0 : I[y * n.w + x]);
        const at = (x, y) => (x < 0 || y < 0 || x >= n.w || y >= n.h ? 0 : n.a[y * n.w + x] / 15);
        for (let y = Math.max(0, Math.floor((n.y - y0 - 5) * ky)); y < Math.min(H, (n.y + n.h - y0 + 5) * ky); y++) { if (y % 6 === 0) yield; for (let x = Math.max(0, Math.floor((n.x - x0 - 5) * kx)); x < Math.min(W, (n.x + n.w - x0 + 5) * kx); x++) {
            const fx = x0 + (x + 0.5) / kx - n.x - 0.5, fy = y0 + (y + 0.5) / ky - n.y - 0.5, ix = Math.floor(fx), iy = Math.floor(fy), wx = fx - ix, wy = fy - iy, o = y * W + x;
            num[o] = Math.max(num[o], (at(ix, iy) * (1 - wx) + at(ix + 1, iy) * wx) * (1 - wy) + (at(ix, iy + 1) * (1 - wx) + at(ix + 1, iy + 1) * wx) * wy);
            dark[o] = Math.max(dark[o], (ins(ix, iy) * (1 - wx) + ins(ix + 1, iy) * wx) * (1 - wy) + (ins(ix, iy + 1) * (1 - wx) + ins(ix + 1, iy + 1) * wx) * wy);
            let s = 0, k = 0;
            for (let j = -4; j <= 4; j += 2) for (let i = -4; i <= 4; i += 2) { const w = 1 / (1 + (i * i + j * j) / 8); s += w * at(ix + i, iy + j); k += w; }
            edge[o] = Math.max(edge[o], Math.min(1, 1.6 * s / k));
        } }
    }
    return { num: num, edge: edge, dark: dark };
}
module.exports = { numbers, over };
