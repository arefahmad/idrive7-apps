'use strict';
/**
 * hudcard.js - the song and the arrival on the head-up display while the map is there (Aref, Dec 4: in Sport the map
 * goes to the HUD; the ETA and the music widget should go with it, neatly, without covering BMW's rev band, speed
 * limit or speed, or the map, and come and go when the map does).
 *
 * One picture under the map, as wide as it: the cover, title and artist at the left, the arrival time and time left at
 * the right. The HUD shows black as nothing, so there is no card behind it, only bright text. Redrawn only when what
 * it says changes (a new song, the minutes ticking); shown only while Maps on cluster's map layer is shown on the HUD
 * (the renderer's status), hidden the moment the map is sent back.
 *
 *   new HudCard(cr, note, fonts)
 *   card.update(on, { music: { title, artist, cover: { px, n } } | null, parts: look.parts() | null }, place)
 *       place: { x, y, w } on the HUD (the map's own quad: under it)
 */
const { Canvas } = require('./kit/canvas');

const H = 62, COVER = 50;
const WHITE = '#ffffff', GRAY = '#ffffffb0', COL = { green: '#30d158', yellow: '#ffd60a', red: '#ff453a', orange: '#ff9f0a' };

function fit(cv, t, size, max, o) {
    t = String(t || '');
    if (cv.textWidth(t, size, o) <= max) return t;
    while (t.length > 1 && cv.textWidth(t + '…', size, o) > max) t = t.slice(0, -1);
    return t + '…';
}

class HudCard {
    constructor(cr, note, fonts) {
        this.cr = cr; this.note = note; this.fonts = fonts || { bold: 'bold', med: 'label' };
        this.ref = null; this.key = null; this.shown = false; this.place = null; this.hasPixels = false;
    }

    _make(place) {
        const k = place.x + ',' + place.y + ',' + place.w;
        if (this.ref && this.placeKey === k) return;
        if (this.ref) { try { this.cr.drop(this.ref); } catch (e) { /* gone */ } this.ref = null; }
        this.placeKey = k; this.w = place.w;
        this.ref = this.cr.image({ target: 'hud', klass: 'overlay', z: 1, x: place.x, y: place.y, w: place.w, h: H, iw: place.w, ih: H,
            sampling: 'bilinear', fps: 2, visible: false });
        this.key = null; this.hasPixels = false; this.shown = false;
        this.note('HUD card: made at ' + k + ' (' + place.w + 'x' + H + ')');
    }

    _draw(c) {
        const W = this.w, cv = new Canvas(W, H), B = { font: this.fonts.bold, literal: true }, M = { font: this.fonts.med, literal: true };
        // right: the arrival, then the time left and distance under it
        let rightW = 0;
        const p = c.parts || [];
        const arr = p.find((q) => q.k === 'arrival'), min = p.find((q) => q.k === 'min'), dist = p.find((q) => q.k === 'dist');
        if (arr) {
            const t = arr.v + (arr.u && arr.u !== 'arrival' ? ' ' + arr.u : '');
            rightW = Math.max(rightW, cv.textWidth(t, 26, B));
            cv.text(t, W - 4, 28, 26, WHITE, Object.assign({ align: 'right' }, B));
        }
        const sub = [min ? min.v + ' ' + min.u : '', dist ? dist.v + (dist.u ? ' ' + dist.u : '') : ''].filter(Boolean).join('  ·  ');
        if (sub) {
            rightW = Math.max(rightW, cv.textWidth(sub, 18, M));
            cv.text(sub, W - 4, 54, 18, min && min.c ? (COL[min.c] || COL.green) : GRAY, Object.assign({ align: 'right' }, M));
        }
        // left: the cover and the song, kept clear of the right part
        const m = c.music;
        if (m && m.title) {
            let x = 4;
            if (m.cover && m.cover.px) {
                const sq = new Canvas(COVER, COVER);
                sq.drawImage(m.cover.px, m.cover.n, m.cover.n, 0, 0, COVER, COVER);
                // rounded corners: the corners' pixels cleared (black shows nothing on the HUD)
                const r = 9, d = sq.d;
                for (let yy = 0; yy < COVER; yy++) for (let xx = 0; xx < COVER; xx++) {
                    const cx = xx < r ? r - xx - 0.5 : xx >= COVER - r ? xx - (COVER - r) + 0.5 : 0, cy = yy < r ? r - yy - 0.5 : yy >= COVER - r ? yy - (COVER - r) + 0.5 : 0;
                    if (cx && cy && cx * cx + cy * cy > r * r) d[(yy * COVER + xx) * 4 + 3] = 0;
                }
                cv.drawImage(sq.d, COVER, COVER, x, (H - COVER) / 2, COVER, COVER);
                x += COVER + 12;
            }
            const max = Math.max(60, W - x - (rightW ? rightW + 24 : 4));
            cv.text(fit(cv, m.title, 22, max, B), x, 28, 22, WHITE, B);
            cv.text(fit(cv, m.artist, 18, max, M), x, 52, 18, GRAY, M);
        }
        return cv;
    }

    /** on: the map is on the HUD now; c: what to say; place: where (under the map). */
    update(on, c, place) {
        const has = !!(c && ((c.music && c.music.title) || (c.parts && c.parts.length)));
        const want = !!(on && has && place);
        if (want) {
            this._make(place);
            const key = JSON.stringify([c.music ? [c.music.title, c.music.artist, c.music.cover ? c.music.cover.n + ':' + (c.music.ver || '') : ''] : null, c.parts || null, this.w]);
            if (key !== this.key) {
                try {
                    const cv = this._draw(c);
                    this.cr.pixels(this.ref, null, Buffer.from(cv.d));
                    this.key = key; this.hasPixels = true;
                } catch (e) { this.note('HUD card: draw: ' + e.message); }
            }
        }
        const show = want && this.hasPixels;
        if (this.ref && show !== this.shown) {
            this.shown = show;
            try { this.cr.set(this.ref, { visible: show }); } catch (e) { /* next */ }
            this.note('HUD card: ' + (show ? 'shown with the map' : 'hidden'));
        }
    }

    /** at once (the map is being sent back) */
    hide() { if (this.ref && this.shown) { this.shown = false; try { this.cr.set(this.ref, { visible: false }); } catch (e) { /* */ } this.note('HUD card: hidden with the map'); } }
}

module.exports = { HudCard, H };
