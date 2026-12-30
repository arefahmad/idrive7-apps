'use strict';
/**
 * music.js - Cabin Light's Music mode: the ambient light moves with the song's beat.
 *
 * The car doesn't hand apps the sound, so the beats come from the owner's homelab (beat_map.py): for each song, the
 * beat times, how hard each one hits (0-1), the bar starts and the loud / quiet stretches, copied into this app's
 * data folder as beats/<key>.json (key: Car Lyrics' lyrics key, title + main artist). The song and where it is come
 * from the car's media player (Car Lyrics' nowplaying.js), followed with a clock between the car's updates.
 *
 * level(t) -> null (no beat map, paused, Music off) or { k, hue } for the moment t (ms epoch): k = the brightness
 * factor (0-1) for the light at that moment, hue = degrees to turn the colour by (parked flashes change colour each
 * bar). Driving: a soft pulse, never under 55 % of the look's brightness and no colour change. Parked: full flashes.
 * A light write takes ~200 ms through the head unit's gateway: lights.js asks for the moment its frame lands.
 *
 *   const m = new Music({ signals, log, dataDir, settings, moving: () => bool|null }); m.start();
 *   m.level(Date.now() + 300)      m.state() -> { song, bpm, beats, playing } for the screen
 */
const fs = require('fs');
const path = require('path');
const NP = require('./nowplaying');
const LyricsLib = require('./lyrics');

const IFACES = [
    { iface: 'de.bmw.infotainment.a4a.carplay.CarPlayManager', instances: ['CarPlayManagerInst1'] },
    // only what the song, its time and play / pause come in: CarPlay and the two Bluetooth phones, and the HMI's own
    // media screen as the fallback (all ~8 sources x 31 fields kept vsomeipd busy)
    { iface: 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', instances: ['CarPlayMedia', 'ExternalDeviceBtA', 'ExternalDeviceBtB'], only: true,
        fields: ['currentItemMetadata', 'currentItemTime', 'currentItemId', 'playerState', 'playbackSpeed'] },
    { iface: 'de.bmw.infotainment.hmi.hmimediastate.HmiMediaState', instances: ['HMI_CID'], only: true, fields: ['mainMenuMetadata', 'playerMetadata', 'trackProgress'] },
];
const NUDGE = 0.3, SNAP_MS = 1500, HOLD_MS = 4000;   // the song clock (as Car Lyrics')
const DECAY_DRIVE = 260, DECAY_PARK = 200;           // ms for a beat's light to fall back
const FLOOR_DRIVE = 0.55, FLOOR_PARK = 0.06;         // the dimmest the light gets between beats
const FLOW_FLOOR_DRIVE = 0.2, FLOW_FLOOR_PARK = 0.08; // Flow: the dimmest the light gets (Dec 11: was 0.45 / 0.25)

class Music {
    constructor(o) {
        this.signals = o.signals; this.log = o.log; this.settings = o.settings; this.moving = o.moving || (() => null);
        this.dir = path.join(o.dataDir || '/tmp', 'beats');
        // a song with no map: asked of the homelab at once (Dec 8: maps came every 2 h, 20 songs at a time, so a song's
        // first plays had none); <data>/translate.json { host, key } as Car Lyrics'; request(m, host, path, headers, body)
        this.request = o.request || null; this.cfgFile = path.join(o.dataDir || '/tmp', 'translate.json');
        this.asked = new Map(); this.asking = null;
        // Album colours: the song's cover (artwork.js, as ETA Bar's: the car's file, the pack, iTunes) -> two LED colours
        this.artwork = o.artwork || null; this.palKey = null; this.palVal = null;
        this.np = null; this.cur = null; this.clk = null; this.map = null; this.mapKey = null;
    }

    start() {
        this.np = new NP.NowPlaying(this.signals, this.log, IFACES);
        this.np.onChange(() => { try { this._follow(); } catch (e) { this.log.warn('music: ' + e.message); } });
        return this.np.start().catch((e) => this.log.warn('music: now playing: ' + e.message));
    }

    on() { return (this.settings.get('music') || 'off') !== 'off'; }
    mode() { return this.settings.get('music') || 'flow'; }
    /** Flow's brightness under these (Colour flow and Album colours add colour to it). */
    flowLike() { const m = this.mode(); return m === 'flow' || m === 'colour' || m === 'album'; }

    /** Album colours: { upper, lower } (rgb) from the song's cover, or null while it loads. */
    pal() {
        if (this.mode() !== 'album' || !this.artwork || !this.cur) return null;
        let e = null;
        try { e = this.artwork.get({ title: this.cur.title, artist: this.cur.artist, album: this.cur.album, cover: this.cur.cover }); } catch (err) { return null; }
        if (!e || e.state !== 'ready' || !e.cover) return this.palKey === this.cur.key ? this.palVal : null;
        const k = this.cur.key + '#' + e.ver;
        if (k !== this.palKey) {
            this.palKey = k; this.palVal = palette(e.cover, e.n);
            this.log.info('music: album colours for "' + this.cur.title + '": ' + JSON.stringify(this.palVal));
        }
        return this.palVal;
    }

    /** Colour flow: the look's colour turns slowly with the song, +-20 degrees over 16 bars, every light at once. */
    static colourHue(pos, period) { const h = 20 * Math.sin(2 * Math.PI * pos / (period * 64)); return (h + 360) % 360; }

    _follow() {
        if (!this.on()) { if (this.cur) { this.cur = null; this.map = null; this.clk = null; } return; }   // (Music off: nothing to follow, Dec 15)
        const t = this.np.track();
        if (!t) return;
        const key = t.title + '|' + t.artist;
        if (!this.cur || this.cur.key !== key) {
            this.cur = { key, title: t.title, artist: t.artist, album: t.album || '', cover: t.cover || null, duration: t.duration || 0 };
            this.clk = null;
            this._load();
        }
        const playing = t.direct ? !!t.playing : true;
        this.cur.playing = playing;
        if (t.position === null || t.position === undefined) return;
        const at = t.positionAt || Date.now();
        const c = this.clk;
        if (!c) { this.clk = { pos: t.position, at, playing, last: t.position }; return; }
        if (t.position === c.last && playing === c.playing) return;
        const pred = this._clockAt(at), gap = t.position - pred;
        c.pos = !playing || !c.playing || Math.abs(gap) > SNAP_MS ? t.position : pred + gap * NUDGE;
        c.at = at; c.playing = playing; c.last = t.position;
    }

    /** The song's time as it is heard: ahead of the phone's by as much sooner as the car plays the sound (Dec 30, sounddelay.js). */
    _soundAt(t) { if (!this.early) { try { this.early = require('./sounddelay').soundDelay(); } catch (e) { this.early = () => 0; } } return this._clockAt(t) + this.early(); }
    _clockAt(t) { const c = this.clk; return c.pos + (c.playing ? Math.min(t - c.at, HOLD_MS) : 0); }

    /** the song's beat map from the data folder (the homelab copies new ones in: looked for again each minute) */
    _load() {
        const key = LyricsLib.Lyrics.diskKey({ title: this.cur.title, artist: this.cur.artist });
        this.mapKey = key; this.map = null; this.loadedAt = Date.now();
        try {
            const m = JSON.parse(fs.readFileSync(path.join(this.dir, key + '.json'), 'utf8'));
            if (m && Array.isArray(m.beats) && m.beats.length > 8) {
                // very fast tempos (a beat tracker often counts double): every other beat, so the lights don't race
                const every = m.bpm > 140 ? 2 : 1;
                this.map = { bpm: m.bpm / every, beats: m.beats.filter((_, i) => i % every === 0), hit: (m.hit || []).filter((_, i) => i % every === 0),
                    bar: (m.bar || []).filter((_, i) => i % every === 0), loud: m.loud || [] };
                let n = 0;
                this.map.bars = this.map.beats.map((_, i) => (n += this.map.bar[i] ? 1 : 0));   // bars started by each beat
                this.map.span = Music.span(this.map.loud);                                       // (Flow: the song's own range)
                this.log.info('music: "' + this.cur.title + '" ' + this.map.bpm + ' BPM, ' + this.map.beats.length + ' beats');
            } else { this.log.info('music: no beat map for "' + this.cur.title + '" yet'); this._ask(); }
        } catch (e) { this.log.info('music: no beat map for "' + this.cur.title + '" yet'); this._ask(); }
    }

    /** The homelab makes this song's map now (~15-20 s): polled, saved into beats/, used as soon as it's there. */
    _ask() {
        if (!this.request || this.asking || !this.on()) return;
        let c = null;
        try { c = JSON.parse(fs.readFileSync(this.cfgFile, 'utf8')); } catch (e) { return; }
        if (!c || !c.host || !c.key) return;
        const key = this.mapKey, cur = this.cur;
        if (Date.now() - (this.asked.get(key) || 0) < 30 * 60000) return;
        this.asked.set(key, Date.now());
        const body = JSON.stringify({ title: cur.title, artist: cur.artist, duration: cur.duration || 0, key: key });
        const t0 = Date.now(), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
        this.log.info('music: asking the homelab for "' + cur.title + '"\'s beats');
        this.asking = (async () => {
            while (Date.now() - t0 < 4 * 60000) {
                const r = await this.request('POST', c.host, '/api/lyrics/beats', { 'Content-Type': 'application/json', 'X-Lyrics-Key': c.key }, body);
                if (r.status === 429) { await wait(15000); continue; }
                if (r.status !== 200) throw new Error('homelab HTTP ' + r.status);
                const j = JSON.parse(r.body.toString('utf8'));
                if (j.done) {
                    if (!j.ok || !j.map || !Array.isArray(j.map.beats)) { this.log.info('music: no beats from the homelab for "' + cur.title + '" (' + (j.note || '') + ')'); return; }
                    try { fs.mkdirSync(this.dir); } catch (e) { /* there */ }
                    fs.writeFileSync(path.join(this.dir, key + '.json'), JSON.stringify(j.map));
                    this.log.info('music: beats for "' + cur.title + '" from the homelab in ' + Math.round((Date.now() - t0) / 1000) + ' s');
                    if (this.mapKey === key) this._load();
                    return;
                }
                await wait(5000);
            }
            this.log.info('music: the homelab took too long for "' + cur.title + '"');
        })().catch((e) => this.log.warn('music: beats: ' + e.message)).then(() => { this.asking = null; });
    }

    /** the light at moment t (ms epoch): { k, hue } or null */
    level(t) {
        if (!this.on() || !this.cur || !this.clk || !this.cur.playing) return null;
        const pal = this.pal();
        if (!this.map) {
            if (Date.now() - (this.loadedAt || 0) > 60000) this._load();
            return pal ? { k: 1, hue: 0, pal: pal } : null;          // (album colours even before the beat map)
        }
        const pos = this._soundAt(t), b = this.map.beats;
        if (this.flowLike()) {
            const v = this.flowAt(pos, 60000 / this.map.bpm);
            if (!v) return pal ? { k: 1, hue: 0, pal: pal } : null;
            if (this.mode() === 'colour') v.hue = Music.colourHue(pos, 60000 / this.map.bpm);
            if (pal) v.pal = pal;
            return v;
        }
        // the last beat at or before pos (binary search)
        let lo = 0, hi = b.length - 1;
        if (pos < b[0] || pos > b[hi] + 2000) return null;
        while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (b[mid] <= pos) lo = mid; else hi = mid - 1; }
        const dt = pos - b[lo], hit = this.map.hit[lo] == null ? 0.7 : this.map.hit[lo];
        const sec = this.map.loud.find((s) => pos >= s[0] && pos < s[1]);
        const loud = sec ? 0.4 + 0.6 * sec[2] : 1;                       // quiet stretches: gentler
        const parked = this.moving() === false && this.settings.get('music') === 'flash';
        const decay = Math.exp(-dt / (parked ? DECAY_PARK : DECAY_DRIVE));
        const floor = parked ? FLOOR_PARK : FLOOR_DRIVE;
        const k = floor + (1 - floor) * Math.min(1, hit * loud * 1.15) * decay;
        // parked: the colour turns 40 degrees each bar
        const bars = this.map.bars[lo] || 0;
        return { k: Math.max(0, Math.min(1, k)), hue: parked ? (bars * 40) % 360 : 0 };
    }

    /**
     * The light changes for the beats between two moments (ms epoch), for a writer that takes writeMs a write and
     * does one at a time: [{ at (epoch: when it should show), bus (0, 1, or null: both), k (0-1), hue }]. Each beat:
     * the light up at the beat, back down half a beat later. A beat long enough for four writes: both sides; else
     * the sides take turns (left on one beat, right on the next), so every beat still shows.
     */
    plan(from, to, writeMs) {
        if (!this.on() || !this.cur || !this.clk || !this.cur.playing) return [];
        if (!this.map) {
            // Album colours with no beat map yet: the cover's colours, still (one step a second, written once)
            const pal = this.pal();
            if (!pal) return [];
            const out = [];
            for (let t = Math.ceil(from / 1000) * 1000; t <= to; t += 1000) out.push({ at: t, bus: (t / 1000) % 2, k: 1, hue: 0, pal: pal, key: 'p' + t, soft: true });
            return out;
        }
        if (this.flowLike()) return this._flow(from, to, writeMs);
        const p0 = this._soundAt(from), off = from - p0;          // song ms -> epoch: + off
        const b = this.map.beats, out = [], period = 60000 / this.map.bpm;
        const both = period >= 4 * writeMs;
        const parked = this.moving() === false && this.settings.get('music') === 'flash';
        const floor = parked ? FLOOR_PARK : FLOOR_DRIVE;
        for (let i = 0; i < b.length; i++) {
            const at = b[i] + off;
            if (at < from - 50) continue;
            if (at > to) break;
            const hit = this.map.hit[i] == null ? 0.7 : this.map.hit[i];
            const sec = this.map.loud.find((x) => b[i] >= x[0] && b[i] < x[1]);
            const loud = sec ? 0.4 + 0.6 * sec[2] : 1;
            const k = floor + (1 - floor) * Math.min(1, hit * loud * 1.15);
            const hue = parked ? ((this.map.bars[i] || 0) * 40) % 360 : 0;
            const bus = both ? null : i % 2;
            out.push({ at: at, bus: bus, k: k, hue: hue, beat: i });
            out.push({ at: at + period * 0.5, bus: bus, k: floor, hue: hue, beat: i, down: true });
        }
        return out;
    }

    /**
     * Flow (the default): the light follows the song's shape, not its hits. Brightness rises and falls with the song's
     * energy (its loudness, smoothed over a few seconds, so a chorus swells and a verse settles), with a breath on
     * each bar's first beat; the colour stays the look's own (before Dec 8 it drifted up to 45 degrees as the song
     * built). The two sides are written in turn, each a moment after the other, so a change travels across the cabin.
     * Small steps only (a write every ~0.4 s a side, skipped when the light would barely change).
     */
    _flow(from, to, writeMs) {
        const W = Math.max(150, writeMs), out = [], step = W, mode = this.mode(), pal = this.pal();
        const p0 = this._soundAt(from), off = from - p0, period = 60000 / this.map.bpm;
        let t = Math.ceil(from / step) * step;
        for (; t <= to; t += step) {
            const slot = Math.round(t / step), bus = slot % 2;
            // the second side a moment later: a wave (Flow); Colour flow and Album colours: every light the same moment, so
            // the two sides never show two shades of one colour (Dec 8)
            const pos = t - off + (bus && mode === 'flow' ? 120 : 0);
            const v = this.flowAt(pos, period);
            if (!v) continue;
            const hue = mode === 'colour' ? Music.colourHue(pos, period) : v.hue;
            out.push({ at: t, bus: bus, k: v.k, hue: hue, pal: pal, key: 'f' + slot, soft: true });
        }
        return out;
    }

    /** Flow's light at song time pos (ms): { k, hue } */
    flowAt(pos, period) {
        const m = this.map;
        if (pos < m.beats[0] - 2000 || pos > m.beats[m.beats.length - 1] + 3000) return null;
        // energy: the 4 s loudness windows, joined smoothly (cosine between their middles)
        const L = m.loud;
        let e = 0.6;
        if (L.length) {
            const mid = (s) => (s[0] + s[1]) / 2;
            let i = 0;
            while (i + 1 < L.length && mid(L[i + 1]) <= pos) i++;
            const a = L[i], b = L[Math.min(L.length - 1, i + 1)];
            const f = b === a ? 0 : Math.max(0, Math.min(1, (pos - mid(a)) / (mid(b) - mid(a))));
            e = a[2] + (b[2] - a[2]) * (0.5 - 0.5 * Math.cos(Math.PI * f));
        }
        // stretched to the song's own range (its quiet and loud stretches), so every song uses the whole swing, not
        // only one that goes from silence to very loud (Dec 11, Aref: Flow didn't seem to move; most songs' windows sit
        // between ~0.3 and 0.7, so the light stayed between ~65 % and ~97 % of the look's brightness)
        const sp = m.span === undefined ? (m.span = Music.span(L)) : m.span;
        if (sp) e = Math.max(0, Math.min(1, (e - sp[0]) / (sp[1] - sp[0])));
        // the bar's first beat: a breath (up to 30 %), easing in and out over the bar
        let breath = 0;
        const b = m.beats;
        let lo = 0, hi = b.length - 1;
        while (lo < hi) { const md = (lo + hi + 1) >> 1; if (b[md] <= pos) lo = md; else hi = md - 1; }
        let bi = lo; while (bi > 0 && !m.bar[bi]) bi--;
        const sinceBar = pos - b[bi], bar = period * 4;
        if (sinceBar >= 0 && sinceBar < bar) breath = Math.pow(0.5 + 0.5 * Math.cos(2 * Math.PI * sinceBar / bar), 2);
        // (driving: never under 20 % of the look's brightness, ~25 % in the quietest stretch; parked: down to ~14 %)
        const parked = this.moving() === false;
        const floor = parked ? FLOW_FLOOR_PARK : FLOW_FLOOR_DRIVE;
        const k = floor + (1 - floor) * (0.1 + 0.9 * e) * (0.7 + 0.3 * breath);
        // the colour stays the look's own (Dec 8, Aref: Comfort's blue drifted to purple, each side at its own moment:
        // "the lights are all over the place"); only the brightness flows
        return { k: k, hue: 0 };
    }

    /**
     * A song's loudness range for Flow: [quiet, loud] (its 10th and 90th percentile 4 s window), or null when the
     * song barely changes (under 0.15 apart: stretching would turn small wobbles into big swings).
     */
    static span(loud) {
        const v = (loud || []).map((s) => s[2]).filter((x) => typeof x === 'number').sort((a, b) => a - b);
        if (v.length < 4) return null;
        const lo = v[Math.floor(0.1 * (v.length - 1))], hi = v[Math.ceil(0.9 * (v.length - 1))];
        return hi - lo >= 0.15 ? [lo, hi] : null;
    }

    state() {
        return { song: this.cur ? this.cur.title + ' - ' + this.cur.artist : null, bpm: this.map ? this.map.bpm : null,
            beats: this.map ? this.map.beats.length : 0, playing: !!(this.cur && this.cur.playing), on: this.on() };
    }
}

/**
 * Two LED colours from a cover (n x n RGBA): the strongest hue (by how much of the cover is that colour, weighted by
 * how vivid) for the upper lights, the next one at least 45 degrees away for the lower ones (else the first, turned 35
 * degrees). LEDs show only vivid colour, so each is taken at full brightness and at least 70 % saturation; a cover
 * with almost no colour (black and white) gives warm white.
 */
function palette(px, n) {
    const bins = new Array(12).fill(0).map(() => ({ w: 0, r: 0, g: 0, b: 0 }));
    let vivid = 0, total = 0;
    const step = Math.max(1, Math.floor(n / 48));
    for (let y = 0; y < n; y += step) for (let x = 0; x < n; x += step) {
        const i = (y * n + x) * 4, r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
        const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx, s = mx ? (mx - mn) / mx : 0;
        total++;
        if (v < 0.18 || s < 0.22) continue;
        let h = 0;
        if (mx === r) h = ((g - b) / (mx - mn)) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
        h = (h * 60 + 360) % 360;
        const w = s * v, bin = bins[Math.floor(h / 30) % 12];
        bin.w += w; bin.r += px[i] * w; bin.g += px[i + 1] * w; bin.b += px[i + 2] * w; vivid++;
    }
    const WARM = [255, 170, 90];
    if (!total || vivid < total * 0.04) return { upper: WARM, lower: WARM };
    const order = bins.map((b, i) => ({ b: b, i: i })).filter((x) => x.b.w > 0).sort((a, c) => c.b.w - a.b.w);
    const led = (b) => {
        const r = b.r / b.w, g = b.g / b.w, bl = b.b / b.w, mx = Math.max(r, g, bl), mn = Math.min(r, g, bl);
        let h = 0;
        if (mx === mn) h = 0; else if (mx === r) h = ((g - bl) / (mx - mn)) % 6; else if (mx === g) h = (bl - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
        h = (h * 60 + 360) % 360;
        const s = Math.max(0.7, mx ? (mx - mn) / mx : 0);
        return { h: h, rgb: hsv(h, s, 1) };
    };
    const a = led(order[0].b);
    const far = order.slice(1).find((x) => { const h = led(x.b).h, d = Math.abs(h - a.h); return Math.min(d, 360 - d) >= 45 && x.b.w >= order[0].b.w * 0.12; });
    const b = far ? led(far.b) : { rgb: hsv((a.h + 35) % 360, 0.85, 1) };
    return { upper: a.rgb, lower: b.rgb };
}
function hsv(h, s, v) {
    const c = v * s, x = c * (1 - Math.abs(((h / 60) % 2) - 1)), m = v - c;
    const [r, g, b] = h < 60 ? [c, x, 0] : h < 120 ? [x, c, 0] : h < 180 ? [0, c, x] : h < 240 ? [0, x, c] : h < 300 ? [x, 0, c] : [c, 0, x];
    return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

module.exports = { Music, palette };
