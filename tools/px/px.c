/*
 * px.wasm: the covers' pixel work for Car Lyrics, ETA Bar and Cabin Light (apps/aref_carlyrics/art/px.js), out of
 * JavaScript (2026-12-22). The head unit's Node (8.16.2) has no threads; its JavaScript took 0.3-0.9 s for one 600 px
 * JPEG and filled the heap with its blocks (a full garbage collection every few seconds, 60-160 ms each on the car).
 * Here everything lives in the module's own memory: no garbage at all.
 *
 * WebAssembly MVP only (no SIMD, bulk memory or sign extension: V8 6.2). JPEG: stb_image.h (public domain).
 * Built by tools/px/build.sh into art/px_wasm.js (base64, so the shared-module list takes it as a .js file).
 *
 * The arithmetic is artwork.js's (squareResample, backdrops, blobs) in floats, with one difference: values are
 * dithered (a random fraction before the cut to 8 bits) in the blurred pictures, so their slow dark gradients
 * don't show bands when stretched over the screen.
 */
#include <stddef.h>
typedef unsigned char u8; typedef unsigned int u32;
#define EXPORT(n) __attribute__((export_name(#n)))
extern u8 __heap_base;

/* ---- memory: a bump allocator, emptied before each picture; realloc copies ---- */
static u32 top = 0;
static void grow_to(u32 end) {
    u32 have = __builtin_wasm_memory_size(0) * 65536u;
    if (end > have) __builtin_wasm_memory_grow(0, (end - have + 65535u) / 65536u);
}
void *malloc(size_t n) {
    if (!top) top = ((u32)&__heap_base + 15) & ~15u;
    u32 p = top; top += (n + 8 + 15) & ~15u; grow_to(top);
    if (top > __builtin_wasm_memory_size(0) * 65536u) return 0;
    *(u32 *)p = n; return (void *)(p + 8);
}
void free(void *p) { (void)p; }
void *memcpy(void *d, const void *s, size_t n) { u8 *a = d; const u8 *b = s;
    if (!(((u32)a | (u32)b) & 3)) { u32 *x = d; const u32 *y = s; while (n >= 4) { *x++ = *y++; n -= 4; } a = (u8 *)x; b = (const u8 *)y; }
    while (n--) *a++ = *b++; return d; }
void *memset(void *d, int c, size_t n) { u8 *a = d; while (n--) *a++ = (u8)c; return d; }
void *realloc(void *p, size_t n) { void *q = malloc(n); if (p && q) { u32 o = *(u32 *)((u32)p - 8); memcpy(q, p, o < n ? o : n); } return q; }
#define STB_IMAGE_IMPLEMENTATION
#define STBI_ONLY_JPEG
#define STBI_NO_STDIO
#define STBI_NO_LINEAR
#define STBI_NO_HDR
#define STBI_NO_THREAD_LOCALS
#define STBI_NO_FAILURE_STRINGS
#define STBI_MAX_DIMENSIONS 4096
#include "stb_image.h"

static float fmaxf_(float a, float b) { return a > b ? a : b; }
static float fminf_(float a, float b) { return a < b ? a : b; }
static int iround(float v) { return (int)__builtin_floorf(v + 0.5f); }
static u32 seed = 2463534242u;
static inline float rnd(void) { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; return (float)(seed >> 8) * (1.0f / 16777216.0f); }
static inline u8 dith(float v, float r) { v += r; return v < 0 ? 0 : v >= 255.0f ? 255 : (u8)(int)v; }

EXPORT(reset) void reset(void) { top = 0; }
EXPORT(alloc) u8 *alloc_(u32 n) { return malloc(n); }

/* decode: JPEG at p -> RGB pixels (0: not a picture it reads); its sides in dim[] */
static int dim[2];
EXPORT(dims) int *dims_(void) { return dim; }
EXPORT(decode) u8 *decode_(u8 *p, int len) {
    int c; if (!stbi_info_from_memory(p, len, &dim[0], &dim[1], &c) || dim[0] * dim[1] > 4000000) return 0;
    return stbi_load_from_memory(p, len, &dim[0], &dim[1], &c, 3);
}

/* square: RGB sw x sh -> n x n RGBA, centre-cropped, bilinear (averaging first when it shrinks over 2x), corners rounded by r */
static float avg[3];
EXPORT(average) float *average_(void) { return avg; }
EXPORT(square) u8 *square_(const u8 *src, int sw, int sh, int n, int r) {
    int side = sw < sh ? sw : sh; float ox = (sw - side) / 2.0f, oy = (sh - side) / 2.0f, k = (float)side / n;
    u8 *out = malloc(n * n * 4); int *X0 = malloc(n * 4); float *WX = malloc(n * 4);
    if (!out || !X0 || !WX) return 0;
    for (int x = 0; x < n; x++) { float fx = fmaxf_(0, fminf_(sw - 1.001f, ox + (x + 0.5f) * k - 0.5f)); X0[x] = (int)fx; WX[x] = fx - (int)fx; }
    float sr = 0, sg = 0, sb = 0;
    for (int y = 0; y < n; y++) {
        float fy = fmaxf_(0, fminf_(sh - 1.001f, oy + (y + 0.5f) * k - 0.5f)); int y0 = (int)fy; float wy = fy - y0;
        const u8 *R0 = src + y0 * sw * 3, *R1 = R0 + (y0 + 1 < sh ? sw * 3 : 0);
        int cy = r > 0 ? (y < r ? r : y >= n - r ? n - r : -1) : -1, s0 = 0, s1 = 0, s2 = 0;
        u8 *o = out + y * n * 4;
        for (int x = 0; x < n; x++, o += 4) {
            float wx = WX[x], a = (1 - wx) * (1 - wy), b = wx * (1 - wy), c = (1 - wx) * wy, d = wx * wy;
            const u8 *p = R0 + X0[x] * 3, *q = R1 + X0[x] * 3; int e = X0[x] + 1 < sw ? 3 : 0;
            int v0 = (int)(p[0] * a + p[e] * b + q[0] * c + q[e] * d + 0.5f), v1 = (int)(p[1] * a + p[e + 1] * b + q[1] * c + q[e + 1] * d + 0.5f),
                v2 = (int)(p[2] * a + p[e + 2] * b + q[2] * c + q[e + 2] * d + 0.5f);
            o[0] = v0; o[1] = v1; o[2] = v2; o[3] = 255; s0 += v0; s1 += v1; s2 += v2;
            if (cy >= 0) {
                int cx = x < r ? r : x >= n - r ? n - r : -1;
                if (cx >= 0) { float dx = x + 0.5f - cx, dy = y + 0.5f - cy; o[3] = iround(255 * fmaxf_(0, fminf_(1, r - __builtin_sqrtf(dx * dx + dy * dy) + 0.5f))); }
            }
        }
        sr += s0; sg += s1; sb += s2;
    }
    avg[0] = sr / (n * n); avg[1] = sg / (n * n); avg[2] = sb / (n * n);
    return out;
}

/* one box pass (three channels interleaved) along x, then along y (row by row: running column sums, cache-friendly) */
static void box(float *c, float *tmp, float *acc, int w, int h, int r) {
    float inv = 1.0f / (2 * r + 1);
    for (int y = 0; y < h; y++) {
        const float *s = c + y * w * 3; float *d = tmp + y * w * 3, a0 = 0, a1 = 0, a2 = 0;
        for (int i = -r; i <= r; i++) { int j = (i < 0 ? 0 : i > w - 1 ? w - 1 : i) * 3; a0 += s[j]; a1 += s[j + 1]; a2 += s[j + 2]; }
        for (int x = 0; x < w; x++, d += 3) {
            d[0] = a0 * inv; d[1] = a1 * inv; d[2] = a2 * inv;
            int p = (x + r + 1 > w - 1 ? w - 1 : x + r + 1) * 3, q = (x - r < 0 ? 0 : x - r) * 3;
            a0 += s[p] - s[q]; a1 += s[p + 1] - s[q + 1]; a2 += s[p + 2] - s[q + 2];
        }
    }
    int m = w * 3;
    for (int x = 0; x < m; x++) acc[x] = 0;
    for (int i = -r; i <= r; i++) { const float *s = tmp + (i < 0 ? 0 : i > h - 1 ? h - 1 : i) * m; for (int x = 0; x < m; x++) acc[x] += s[x]; }
    for (int y = 0; y < h; y++) {
        float *d = c + y * m; const float *p = tmp + (y + r + 1 > h - 1 ? h - 1 : y + r + 1) * m, *q = tmp + (y - r < 0 ? 0 : y - r) * m;
        for (int x = 0; x < m; x++) { d[x] = acc[x] * inv; acc[x] += p[x] - q[x]; }
    }
}

/* backdrops: the cover (RGBA n x n) -> two w x h pictures one after the other (blurred; the second turned 180 degrees) */
EXPORT(backdrops) u8 *backdrops_(const u8 *px, int n, int w, int h, float blur, float sat, float dimv) {
    int hw = w >> 1, hh = h >> 1; float k = (float)n / hw, oy = (n - hh * k) / 2;
    float *c = malloc(hw * hh * 12), *tmp = malloc(hw * hh * 12), *acc = malloc(hw * 12); u8 *a = malloc(w * h * 8), *t = a + w * h * 4;
    if (!c || !tmp || !acc || !a) return 0;
    for (int y = 0; y < hh; y++) {
        float y0 = oy + y * k, y1 = y0 + k;
        for (int x = 0; x < hw; x++) {
            float r = 0, g = 0, b = 0, m = 0;
            for (float sy = __builtin_floorf(y0); sy < y1; sy += 1.2f) for (float sx = __builtin_floorf(x * k); sx < (x + 1) * k; sx += 1.2f) {
                int iy = (int)sy, ix = (int)sx; if (iy > n - 1) iy = n - 1; if (iy < 0) iy = 0; if (ix > n - 1) ix = n - 1;
                const u8 *s = px + (iy * n + ix) * 4; r += s[0]; g += s[1]; b += s[2]; m++;
            }
            float *o = c + (y * hw + x) * 3; o[0] = r / m; o[1] = g / m; o[2] = b / m;
        }
    }
    for (int i = 0; i < 3; i++) box(c, tmp, acc, hw, hh, (int)(blur / 2));
    for (int y = 0; y < h; y++) {
        float fy = fminf_(hh - 1.001f, fmaxf_(0, (y + 0.5f) / 2 - 0.5f)); int y0 = (int)fy; float wy = fy - y0;
        for (int x = 0; x < w; x++) {
            float fx = fminf_(hw - 1.001f, fmaxf_(0, (x + 0.5f) / 2 - 0.5f)); int x0 = (int)fx; float wx = fx - x0;
            const float *p = c + (y0 * hw + x0) * 3, *q = p + hw * 3; float v[3];
            for (int i = 0; i < 3; i++) v[i] = (p[i] * (1 - wx) + p[i + 3] * wx) * (1 - wy) + (q[i] * (1 - wx) + q[i + 3] * wx) * wy;
            float l = 0.3f * v[0] + 0.59f * v[1] + 0.11f * v[2];
            u8 *o = a + (y * w + x) * 4, *z = t + ((h - 1 - y) * w + (w - 1 - x)) * 4;
            float r = rnd(); for (int i = 0; i < 3; i++) o[i] = z[i] = dith((l + (v[i] - l) * sat) * dimv, r);
            o[3] = z[3] = 255;
        }
    }
    return a;
}

/* blobs: `count` soft round patches of the cover's most different colours, B x B RGBA each, one after the other */
EXPORT(blobs) u8 *blobs_(const u8 *px, int n, int B, int count, float sat, float dimv, const u8 *fade) {
    int side = iround(n / 2.0f); struct { int x0, y0; float c[3], s; int used; } sp[9]; int m = 0, pick[9];
    for (int gy = 0; gy < 3; gy++) for (int gx = 0; gx < 3; gx++, m++) {
        int x0 = iround((n - side) * gx / 2.0f), y0 = iround((n - side) * gy / 2.0f), k = 0; float r = 0, g = 0, b = 0;
        for (int y = y0 + 4; y < y0 + side - 4; y += 4) for (int x = x0 + 4; x < x0 + side - 4; x += 4) { const u8 *s = px + (y * n + x) * 4; r += s[0]; g += s[1]; b += s[2]; k++; }
        r /= k; g /= k; b /= k;
        sp[m].x0 = x0; sp[m].y0 = y0; sp[m].c[0] = r; sp[m].c[1] = g; sp[m].c[2] = b; sp[m].used = 0;
        sp[m].s = fmaxf_(r, fmaxf_(g, b)) - fminf_(r, fminf_(g, b));
    }
    int first = 0; for (int i = 1; i < 9; i++) if (sp[i].s > sp[first].s) first = i;
    pick[0] = first; sp[first].used = 1;
    for (int c = 1; c < count; c++) {
        int best = 0; float bd = -1;
        for (int i = 0; i < 9; i++) { if (sp[i].used) continue; float d = 1e9f;
            for (int j = 0; j < c; j++) { float e = 0; for (int z = 0; z < 3; z++) { float q = sp[i].c[z] - sp[pick[j]].c[z]; e += q * q; } d = fminf_(d, e); }
            if (d > bd) { bd = d; best = i; } }
        pick[c] = best; sp[best].used = 1;
    }
    float *c = malloc(B * B * 12), *tmp = malloc(B * B * 12), *acc = malloc(B * 12), k = (float)side / B; u8 *out = malloc(B * B * 4 * count);
    if (!c || !tmp || !acc || !out) return 0;
    for (int q = 0; q < count; q++) {
        for (int y = 0; y < B; y++) for (int x = 0; x < B; x++) {
            int sx = iround(sp[pick[q]].x0 + (x + 0.5f) * k), sy = iround(sp[pick[q]].y0 + (y + 0.5f) * k); if (sx > n - 1) sx = n - 1; if (sy > n - 1) sy = n - 1;
            const u8 *s = px + (sy * n + sx) * 4; float *o = c + (y * B + x) * 3; o[0] = s[0]; o[1] = s[1]; o[2] = s[2];
        }
        for (int i = 0; i < 3; i++) box(c, tmp, acc, B, B, 9);
        u8 *o = out + q * B * B * 4;
        for (int i = 0; i < B * B; i++, o += 4) {
            const float *v = c + i * 3; float l = 0.3f * v[0] + 0.59f * v[1] + 0.11f * v[2];
            float r = rnd(); for (int z = 0; z < 3; z++) o[z] = dith((l + (v[z] - l) * sat) * dimv, r);
            o[3] = fade[i];
        }
    }
    return out;
}

/* mask: ETA Bar's backdrop shape (slot.js backdropMask, the same arithmetic): the alpha of a W x H layer showing u0, v0, su, sv
 * of the shape's box. E: count edges of 6 floats: ax, ay, ex, ey, 1 / length squared, (ss / the fade's width at it) squared. sx, sy, ss: the
 * safe area the shape is drawn in. Worked out at mw x mh, then scaled up smoothly */
EXPORT(mask) u8 *mask_(const float *E, int count, int W, int H, int mw, int mh, float u0, float v0, float su, float sv,
                       float sx, float sy, float ss, float feather, float opacity) {
    u8 *m = malloc(mw * mh), *out = malloc(W * H); if (!m || !out) return 0;
    for (int y = 0; y < mh; y++) for (int x = 0; x < mw; x++) {
        float lx = (x + 0.5f) / mw, ly = (y + 0.5f) / mh, u = (u0 + lx * su - sx) / ss, v = (v0 + ly * sv - sy) / ss, best = 1; int in = 0;
        const float *e = E;
        for (int i = 0; i < count; i++, e += 6) {
            float dx = u - e[0], dy = v - e[1], t;
            if ((e[1] + e[3] > v) != (e[1] > v) && dx < e[2] * dy / e[3]) in = !in;
            t = fmaxf_(0, fminf_(1, (dx * e[2] + dy * e[3]) * e[4])); dx -= e[2] * t; dy -= e[3] * t;
            best = fminf_(best, (dx * dx + dy * dy) * e[5]);
        }
        float a = 0;
        if (in) {
            a = __builtin_sqrtf(best); a = a * a * (3 - 2 * a);
            if (feather > 0) { float f = fminf_(1, fminf_(fminf_(lx, 1 - lx), fminf_(ly, 1 - ly)) / feather); a *= f * f * (3 - 2 * f); }
        }
        m[y * mw + x] = iround(a * 240 * opacity);
    }
    for (int y = 0; y < H; y++) {
        float fy = fminf_(mh - 1.001f, fmaxf_(0, (y + 0.5f) * mh / H - 0.5f)); int y0 = (int)fy; float wy = fy - y0;
        for (int x = 0; x < W; x++) {
            float fx = fminf_(mw - 1.001f, fmaxf_(0, (x + 0.5f) * mw / W - 0.5f)); int x0 = (int)fx; float wx = fx - x0; const u8 *p = m + y0 * mw + x0;
            out[y * W + x] = iround((p[0] * (1 - wx) + p[1] * wx) * (1 - wy) + (p[mw] * (1 - wx) + p[mw + 1] * wx) * wy);
        }
    }
    return out;
}
