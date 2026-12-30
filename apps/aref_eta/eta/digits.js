'use strict';
/**
 * digits.js - BMW's own numbers on the right gauge (80 60 40 20 0, Power %), where the music backdrop covers them. The cluster draws
 * our picture over BMW's gauge; in BMW's own music widget the numbers lie on the cover. So the part of each number the cover hides is
 * drawn again on it, in BMW's shape and place (Dec 30, Aref: exactly like BMW; holes round the numbers looked like holes, Dec 16).
 * Traced from his photo of Dec 29, placed by his Cluster test grid photo of Dec 16 (within half a cluster px).
 * Each: x, y, w, h (cluster px), 4 bits a pixel, zlib, base64.
 */
const zlib = require('zlib');
const NUMS = [
    [1330, 74, 70, 52, 'eNrtlD0sQ1EUx89rqPpK+mwG0o/EIpHSWi3KKARlYymNgY2NMAgTSxNEsBJfMTKUUUIaNklLEIlBbwdNfFWfe+597/Xe6oCtiTOde97vnv8597x7AQrNFHff0Pzy0kSry66vfaG5lc25cZfXwYm6HaIxI+S0CwMj13rgLB5mm5RdzbTMFQ1VJ4XAASJlmmidAAvi+gWRGglZBCUqrt8QqZWQfVBuxPW7gXyenSfi8RuGAGaZDfb4h0MGgkL3quJU1Q4TSfNGogJywrpvoN4xQETTPvhxRHSkgu/VJTmS5khUhyslZP+PSFaoJg/CvHKzXEQ2RMQoHJEHn8/vbx1lp5tHyIbTIkRLEhzfIMAePUpZyCLO5IOe2TpF7IYQzzcmIK/AJp1FWD4lIiCfHoZkZMQqTZp2NPUNwXIfA+OB7rZJ6t2KyJ4uWUo/XILR/h1HHBJi43t/huBffCEKreueje/9NcKFFgQkpaLVmx1pHgkpwZ94/vBoa2uNes8cmXE53V53VECyluIDyZAEIXhtGWLNh2RvLFZVLCG08AEJwSxFObcRWrSc0QOsCZE0zWsVXoanaYZY2levWTQTCzdiwN2/HaflJmKnQYf5TlU19/h6/U12891Sq5wuVbXDvxWIfQHJ25h1'],
    [1462, 92, 76, 54, 'eNpjYBgFpANGIdfQ0BAXE0coVyUsrWvlzM6V050E4GpEM8+++w8E7969nh4E5Kuvef8fCt6ehCljuf8fAX4LMDCdR+L/L4CqkkEW/O/AwIbCXwBVZY8imsDAjlWVP7LgPwWwqn93zpzZvWsdkqp4IPvNnTN33945s/veNQYGDiD/CNjRUmiqGgWBQICRQVAAomoDWIYDTVUCUuChqpqAR9UBDFUg1wcgqWKnQJU9mo3scHdxooVqASMDo6KgIJoqLrRQ3bZn9567p8+sKC9CtpETV9gDY5uNsCpgbLNjDVVUVQFEqsJt4+vVp3ev7LgPDhNWnKoawax6sFkgVRfgqjYgqYKEaj7cRuyqCuCqIGn1AlYb0VVhd1cCmqoNWNMEsllscFXsaKoawKz5cFUHsdp4rGrmjJkz7sNtfO7qEhrqVoeW7jHy43u8+REj18LcZYclTSDrggBdZME/AuAYgoNfsDKHuQfuiP+vm4ECGftg3HcnHRBlnPuq1WffvXt7qr1EESwg5BK++szZ09NDDNFKQ0FlY0UBFAFBgdE6YugAAEcvbFQ='],
    [1568, 142, 78, 52, 'eNpjYBgFAwEYlZSNlQQFBTDEBQUFhVxcwGzV6l1n7t579+7uneXOaKrm3AWCd/8cgGyr9//h4G8BijIbqHACAwMLkqr//x8hq2I6j1DGiazq/2NkZdL/Ecq4UZR9RlbWDxT4h6TsV2iIs4tLDJppbCBVLfuBZABEGUSSC81tfkD+d7CRARBJiDJOVGVM94H8gwz5CGWfsSkDeeCvAlhZArJVaJbOB3K/MDDUI7wAkQSxHsJVsYK82IBFGQ+KMlsg77cAJFQwTLsIj05QQFyC2h2AbBWKMpBD/xmgKruIqQzkwWewqAjA5Tbm9xAPQLzggGwpD1KAcADZPwVgygxwBYgukH2IAaoM5EYerMpA8VkISvWMIC8kB+JwG0jZylm7d+/eA3Lku6dIpvEg+dQPJRUCEwoPVtNssSmDmMGLZJoOqrIvSMqQLZVEyUhA67ArY521+/Tu3btmlFeActdJB7DkJbCULHJkAbO7IIMANNYcIGY8DwsxcU2bj6yMATlyDdAzIE5lPCjKNuBSxouiLAFDWTwwThUg6Q8OfmEUXQy+7/7/AYoyVu6Dl0dTDTGLPmaTtGQwQ9itYtXKlTPaQwxH6wN6AAAP+Tmk'],
    [1660, 218, 78, 52, 'eNpjYBgFlABBJSWVECNBAShXKKysckZ7R1uIApIapvA5d9+9e/f/3d1TZQZAvmrVvf8Q8O/USrhClnP/EeASAwPzfST+/waYMjtk0W8MDNzI/P8HYcrmI4v+ZGCQRVH2GKqK8Tyy6C8GBjkg9Xf36VW7V59HUsYQfebM7jO7d62a0QMxDaTsMlhGGlkZHLAjlF0EC4Bc+QhDGRu6Mh6syljRlcniNO0HA4MePBjwKtOHmyaHVRkHxFI9HJYKmbhWzFy1akUOItywKGOsPnvuPSieQRH+G6dpMmixYI9dWT+ysh8QZQifXoQpW4+s7BG6pZeQUwgwVd4FgdsJOC0FmvY3SElJURAIQHx77KaBlAkgBR+qsotIXkBRBnLbAeKUbYSnELiyeiyWYgmQPDRl/tiVAU37owBUJ8goKCRkCFF2CCyji6bs36pVq3ef2XP33r2nEEtftqeFpZevR86A+VgiC0s+rcerbAHW7PwNrRT4HwBT1ocW9VLvkfjX4QHg/fbdu7fv7tw9c+bO3bfAkoXRfO8ZcJH0dtf0FERIMRobKykpAeNdQAAS90Ag7JqW3hFEVNHIqEicMpSyEjcwTxYgRhlzmiNxxrUQZZz4jEBilDF1thFlq+VKB6I80TmFKOMsphNlHMuMIhAFAJvwSfo='],
    [1734, 316, 50, 58, 'eNpjYKAJUMQqKiikWuqspCQoiCwo5DZr95m77/69e/f2zp7ljgIwcctz/5HB261Qcbb3/1HBH6gWOzTx//8MIBL16BL/AyAS/RBl797ee/fuHZidgKRjqbOSoJCSksl5EKcAIjEfSTfjfhCnCcJZjyTBAJYoQlIENZYRbFQjhL0ehwSqHcgSYB0OyBIFSBIGyBIJuHQQktiPLHEfSeI8sgeRdDCex3AuslGkSOA0CuIQFIkAXDook0AJEgcCOu5jxDkBO7D4HIsdTCBz/zkg6ZisqCQkqGTi/h7JiWCJt2fuAgE07SLbgS21r8eVP/r/48hRcegSX2F58B6qQbcD4LnZHZpt/wHz1e1iAeSM7uISlpYW4ppqpCSArXRgVMRRmDA54JBgwSUhhkvC3QCHRBoOCcZ0nBIK2CWYywWwS7C24nJtCw4J8ylIHAA/APQJ'],
    [1474, 582, 158, 48, 'eNrtVs1vGkcUn9ldcl7sxlyxazn4hmNHDT2RNKlUuGAlaWWRg1EkN7X3gg+NVe0FpNROurl408hS4BTsJDjcjN2Y3WPBmJm7YWf/l7wZPoRZkByphx54h9nZ2Xm/9/V7M4vQWMbSFWnp4QI88OzCfwJ32yInQYTkXHqIqUUuX2NHzhHipBAKkJT3441KpULI+ztXhwuQ9+vURCh2HvZ+TLpcWFm9MlzEWfaVygjrNXUYXOOwaNFmeKS639+Z4GmhH2+GJaOKlFIBDYN7vbS4YjurfH9bEwsQUMUzMMw+/fMmvE/cm/lxW9hMNoNYr0LMQyqB4gxWJZ1lQfvWs9/vwuM+JHLyVxiug/6kQdkJwNxu7FhOQsBdBLFWU0NkdRQcirjg+ZzlMmCAz4J5RCTbicIX1+V1jLND2oNDWlUdWgkUdzlcgJaRZPCapMUclo9A0YniDXZqufsqeuy65Dwq4FphKMOEcTyserEOXAEpn1iFsH01QKsIa25VRVozrJTqD1ZoHfxxnb3nAiDmLEv5qlIy8eLi9Gi4EP3n0R+0HvbZNRU8vQhKxgVkyESyAVFqbi3YIQp7/Z1dABLPWZW/VQ9cRuRuF2sQqJJjKTkPTMi7zbBcggzxfCWhUI/ddx2NKXr+iaVjrYUNRhspD1wW+ycNlpLynHugifVWVCkRGOwy0lpRvscEQmW7TfYXZWcLeu26/fktfeeBO7i/9hvEqJQ4y0OwIclWfaQIg21i3XmydG9dwGW6KnOHp5tA4gDZnAKDAy3jEiKaTLGr8HoNyhph6QDZIpkAzWCdEUIoBNomVLs7vr0LJM5GnIScH2y0iGjZ02XkE5Z8ABpyd0POI9ucZ2lsgDUQsx+u3biJWCuK9YvgIFyjWPz4RAWgow7cNVqItH7IF6AM4N2HF3s7O3cgA/1wWD8Lxjn/vHAHNwV9lLZ39F8+SzZnXh1vNGF/K4FFPJfh5HwZjfDObE8UoAXPXQFJ+TOj5tfruTMVSsEbS+Vtkrl05mVRjK1Kr7y5M7sG62HO512IpGFVwR0YkMbPhsmHKifU5dRBxTa/KQ1Wdr4LJxm802M8Jo1Bfb9n9IhbO56e2ABDl+CwDisBerJCzFFw0Oz7M7M5HlzMhcV5PkALONtbtoDr0xSJ8VmMeLqiB4du0MbeS9rmMsuAcR6nLI4ZOFFirM87nwVKeN1qHAz2bKgHJ+dAU3g/RRsJUBGm4RYkn5fhWUz0FXaLX1Xyz2ueGzBEelZ/OiSEH7xIefkmiKSnzzkJpF9ebD8QF+iVLqepvWgvwbeerbUvSH+/Kla/4hLG/vFf0ljGMpb/p3wBXtbSqA=='],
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
