'use strict';
/**
 * ETA Bar's music widget on a skip (Dec 30, Aref: "the music widget doesn't spin, and it has a blank cover"): the last song's
 * cover, backdrop, names and bar stay up until the new cover is written, then the card turns (the cluster plays `animate` scale
 * keys itself), Next and Previous the other way; no cover within a second: it turns to the plain tile and again to the cover when
 * it comes. A stand-in cluster here evaluates the keys the way the renderer does and is watched every 4 ms: never a moment with no
 * cover up, every card belongs to the song whose names are shown, the numbers' coat never dips between two covers.
 * Run: node -r ./tools/node8_shim.js test/cover_spin.test.js
 */
const path = require('path'), Module = require('module'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) { if (req === './px') req = path.join(R, 'apps/aref_carlyrics/art/px.js'); if (req === './kit/canvas') return orig.call(this, path.join(R, 'kit/runtime/canvas.js'), parent, ...a); return orig.call(this, req, parent, ...a); };
const S = require(path.join(R, 'apps/aref_eta/eta/slot.js'));
let failed = 0;
const ok = (c, name, more) => { console.log((c ? 'ok   ' : 'FAIL ') + name + (more ? '  (' + more + ')' : '')); if (!c) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const EDGE = { top: 0.45, bottom: 0.12, left: 0.015, right: 0.015 };
const COV = '/tmp/mediaramdisk_hu/covers/';

/**
 * A stand-in cluster: writes a layer only while it is up, a while after it was sent, and counts it (as the status text does, by z
 * and by the nth layer of that z); plays `animate` keys by the clock (linear, holds the last key) so the width a card has is known.
 * o: { ms: write time, counts: false (no counts), animate: false (an older tool), lag: ms the keys start late }.
 */
function cluster(o) {
    const L = {}; let n = 1, sl = null;
    const cr = { jpegs: true, jpegBackdrops: true, L: L, log: [], artWrites: 0, own: 0, native: 0, stops: 0,
        image: (q) => { const id = n++; L[id] = { z: q.z, kind: 'image', writes: 0, op: 1, vis: !!q.visible, now: null, sx: 1, sy: 1, anims: {}, na: 1, made: Date.now() }; return id; },
        effect: (q) => { const id = n++; L[id] = { z: q.z, kind: 'effect', vis: !!q.visible, op: 1, now: 'shade', u: {}, anims: {}, na: 1, sx: 1, sy: 1 }; return id; },
        asset: () => { const id = n++; L[id] = { kind: 'asset', z: 0, anims: {} }; return id; }, drop: (id) => delete L[id], bind() {},
        uniform: (id, k, v) => { if (L[id]) L[id].u[k] = v[0]; },
        status() { if (o.counts !== false && sl) { const w = {}, nth = {}; Object.keys(L).forEach((id) => { const l = L[id], z = l.z; if (!z || l.kind !== 'image') return; nth[z] = nth[z] === undefined ? 0 : nth[z] + 1; if (z !== 20) { w[z] = l.writes; w[z + '#' + nth[z]] = l.writes; } }); sl.writes(w); } },
        put(id, what) { const l = L[id]; const go = () => { if (l.q !== what) return; if (!l.vis) { setTimeout(go, 10); return; } l.now = what; l.writes++; }; l.q = what; setTimeout(go, o.ms || 60); return true; },
        pixels: (id, rects, px) => { const l = L[id]; if (!l) return false; if (l.kind === 'asset') return true; if (l.z === 28) { cr.put(id, 'tile'); return true; } if (l.z === 25 || l.z === 26) { cr.own++; return cr.put(id, 'px' + px[0]); } if (l.z === 21) return cr.put(id, 'px' + Math.round(px[(200 * S.BW + 200) * 4] / 0.6)); return true; },
        jpeg: (id, file) => { cr.native++; return cr.put(id, file); },
        set: (id, q) => { const l = L[id]; if (!l) return; ['opacity', 'visible', 'sx', 'sy', 'z'].forEach((k) => { if (q[k] !== undefined) { const key = k === 'opacity' ? 'op' : k === 'visible' ? 'vis' : k; l[key] = q[k]; } }); cr.log.push([Date.now(), l.z, q]); },
        stop: (id, a) => { if (L[id] && L[id].anims[a]) { delete L[id].anims[a]; cr.stops++; } } };
    if (o.animate !== false) cr.animate = (id, q) => {
        const l = L[id]; if (!l || !q.property || !q.keys) return 0;
        const keys = q.keys.split(' ').map((k) => { const p = k.split(':'); return [Number(p[0])].concat(p[1].split(',').map(Number)); });
        const a = l.na++; l.anims[a] = { prop: q.property, name: q.name, step: q.interp === 'step', keys: keys, t0: Date.now() + (o.lag || 0) }; cr.log.push([Date.now(), l.z, { animate: q.property, name: q.name, keys: keys.length }]); return a;
    };
    sl = new S.Slot(cr, {}, o.note || (() => {}));
    sl.turns = o.turns !== false;                // (the card's turn: off in the car since Dec 31, Aref: "I don't want ... to flip"; o.turns false: as there)
    sl.fonts = { bold: 'bold', med: 'medium' };
    sl.setShape('bmw'); sl.setLook(Object.assign({}, EDGE, o.look || { zoom: 'blur', zoomAmt: '1.15' })); sl.setMusic({ size: 170 }); sl.create(); S.waxCoat('bmw', sl.look);
    // what a layer draws now: its width as a share of its own, by the keys or by what was set
    const width = (l) => {
        const k = Object.keys(l.anims).map((a) => l.anims[a]).filter((a) => a.prop === 'scale')[0];
        if (!k) return l.sx;
        const t = Date.now() - k.t0, K = k.keys; if (t <= K[0][0]) return K[0][1]; if (t >= K[K.length - 1][0]) return K[K.length - 1][1];
        for (let i = 1; i < K.length; i++) if (t <= K[i][0]) return K[i - 1][1] + (K[i][1] - K[i - 1][1]) * (t - K[i - 1][0]) / (K[i][0] - K[i - 1][0]);
        return 1;
    };
    const covers = () => Object.keys(L).map((i) => L[i]).filter((l) => l.kind === 'image' && (l.z === 25 || l.z === 26 || l.z === 28));
    const backs = () => Object.keys(L).map((i) => L[i]).filter((l) => l.kind === 'image' && l.z === 21);
    return { cr, sl, L, width, covers, backs, layer: (z) => Object.keys(L).map((i) => L[i]).filter((l) => l.z === z) };
}
const arts = {};
const art = (v) => { if (arts[v]) return arts[v]; const px = Buffer.alloc(300 * 300 * 4, 255); for (let i = 0; i < px.length; i += 4) px[i] = v; return (arts[v] = { px: px, n: 300 }); };   // (one object a song: the app keeps its cover's too)
const song = (t, bg, dir, extra) => ({ music: Object.assign({ title: 'S' + t, artist: 'A' + t, cover: null, pos: null, dur: null, bg: bg || null, dir: dir }, extra || {}) });
const num = (t) => Number(String(t).slice(1));
const px = (t) => 'px' + t * 10;
const frame = (c) => c.layer(24).filter((l) => l.kind === 'image').pop();     // (the bar is the first at z 24, the frame the one made after)
const nameTitle = (sl) => { try { return JSON.parse(sl.key).music.title; } catch (e) { return null; } };

/**
 * Watches every 4 ms from armed: the covers up (written, visible, opacity), the widest card, which song each belongs to.
 * blank: no cover up at full opacity at all; wrong: a card wider than half whose song is not the one the names show;
 * both: two cards each wider than half at once; coatDip: the coat's opacity under 1 while a cover is turned to another cover.
 */
function watch(c, extra) {
    const w = { blank: 0, wrong: 0, both: 0, ticks: 0, coatDip: 0, mixed: 0, maxUnder: 0 };
    w.on = false; w.coatCheck = false;
    w.timer = setInterval(() => {
        if (!w.on) return;
        w.ticks++;
        const cv = c.covers().filter((l) => l.vis && l.now), up = cv.filter((l) => l.op >= 0.98);
        if (!up.length) w.blank++;
        const wide = cv.filter((l) => l.op > 0.5 && c.width(l) > 0.5);
        if (wide.length > 1) w.both++;
        const t = nameTitle(c.sl);
        wide.forEach((l) => { const s = l.now === 'tile' ? null : l.now; if (s !== null && t && s !== px(num(t)) && !/\.jpg$/.test(s)) w.wrong++; });
        if (w.coatCheck) c.layer(22).forEach((l) => { if (l.vis && l.op < 0.99) w.coatDip++; });
        if (extra) extra(w);
    }, 4);
    w.stop = () => clearInterval(w.timer);
    return w;
}
const settle = async (c, ms) => { await wait(ms); };

(async () => {
    const PX = require(path.join(R, 'apps/aref_carlyrics/art/px.js')); await PX.load();
    const lookBmw = Object.assign({ edges: 'bmw', zoom: 'full', wax: 1, opacity: 1, nums: true }, EDGE);

    {   // as in the car: no turn, the new cover fades in over the old one, nothing scaled, never blank
        const c = cluster({ turns: false }), sl = c.sl; sl.setLook(lookBmw); ok(S.Slot.prototype.turns === false, 'the card does not turn in the car');
        sl.update(true, song(1, art(10), 1)); await wait(600); sl.update(true, song(1, art(10), 1)); await wait(300);
        const w = watch(c); w.on = true; sl.update(true, song(2, null, 1)); await wait(30); sl.update(true, song(2, art(20), 1)); let sum = 9;
        for (let i = 0; i < 130; i++) { await wait(5); const v = c.covers().filter((l) => l.vis && l.op > 0); sum = Math.min(sum, v.length ? Math.max.apply(null, v.map((l) => l.op)) : 0); }
        w.stop();
        ok(c.cr.log.filter((e) => e[2].animate).length === 0, 'fade: no keys, no shade'); ok(w.blank === 0 && sum === 1, 'fade: one cover is always whole under the fade', 'lowest ' + sum);
        const up = c.covers().filter((l) => l.op === 1 && l.vis); ok(up.length === 1 && up[0].now === 'px20' && c.width(up[0]) === 1 && nameTitle(sl) === 'S2', 'fade: then the new cover alone, with its names');
        sl.update(true, song(1, art(10), -1)); await wait(700); const u2 = c.covers().filter((l) => l.op === 1 && l.vis); ok(u2.length === 1 && u2[0].now === 'px10', 'fade: and back');
    }

    for (const dir of [1, -1]) {
        // Next (1) and Previous (-1): the card turns, never blank, names change at the middle, the two ways turn opposite
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw);
        sl.update(true, song(1, art(10), dir)); await wait(600); sl.update(true, song(1, art(10), dir)); await wait(400);
        ok(c.covers().filter((l) => l.op === 1 && l.now === 'px10').length === 1, (dir > 0 ? 'Next' : 'Previous') + ': the first song is up whole');
        const w = watch(c); w.on = true; w.coatCheck = true;
        const names = [], seenAt = (t0) => Date.now() - t0;
        sl.update(true, song(2, null, dir)); await wait(30);
        const t0 = Date.now(); sl.update(true, song(2, art(20), dir));
        let midAt = 0, key1 = nameTitle(sl);
        for (let i = 0; i < 160; i++) { await wait(5); const t = nameTitle(sl); if (t === 'S2' && !midAt) midAt = seenAt(t0); }
        w.stop();
        ok(key1 === 'S1', 'the old names stay up while the new cover is made', key1);
        const an = c.cr.log.filter((e) => e[2].animate === 'scale').length, sh = c.cr.log.filter((e) => e[2].animate === 'uniform' && e[2].name === 'u_s').length;
        ok(an >= 3, 'the old and new cover and the frame each play scale keys on the cluster', an + ' scale animations');
        ok(sh === 1, 'the shade is animated (once)');
        const shade = c.layer(27)[0];
        ok(shade && shade.u.u_s === dir, 'the turning-away side is the right one for Next, the left for Previous', 'u_s ' + (shade && shade.u.u_s));
        ok(midAt > 280 && midAt < 560, 'the names change at the turn\'s middle', midAt + ' ms after the cover was sent (about 70 write + 340)');
        ok(w.blank === 0, 'never a moment with no cover up', w.blank + ' of ' + w.ticks + ' looks');
        ok(w.wrong === 0, 'every wide card belongs to the song the names show', 'wrong ' + w.wrong);
        ok(w.both === 0, 'never two wide cards at once (a turn, not a mix)', 'both ' + w.both);
        ok(w.coatDip === 0, 'the numbers\' coat stays whole through the turn', 'dips ' + w.coatDip);
        const cv = c.covers(); const now = cv.filter((l) => l.op === 1 && l.vis && l.now === 'px20'), old = cv.filter((l) => l.now === 'px10');
        ok(now.length === 1 && c.width(now[0]) === 1 && old.every((l) => l.op === 0 || !l.vis), 'afterwards: the new cover whole, the old one dark', now.length + ' up');
        ok(Object.keys(c.L).every((i) => Object.keys(c.L[i].anims).length === 0) && c.cr.stops >= 5, 'the keys are stopped, nothing left playing', c.cr.stops + ' stopped');
        ok(c.backs().filter((l) => l.vis && l.op === 1).length === 1 && c.backs().filter((l) => l.vis && l.op === 1)[0].now === 'px20', 'the backdrop is the new one, the old one dark');
        ok(sl.disp.title === 'S2' && sl.disp.face === 1 && !sl.flip, 'the song on display is the new one');
        sl.update(true, song(2, art(20), dir)); await wait(100);
        // the turn's two ways differ: the shade starts on the side turning away, the first sample's order for Next and Previous
        if (dir === 1) global.__u1 = shade.u.u_s; else ok(global.__u1 === -shade.u.u_s, 'Next and Previous turn opposite ways', global.__u1 + ' vs ' + shade.u.u_s);
        // the next skip comes back to the first pair
        sl.update(true, song(3, art(30), dir)); await wait(900);
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px30').length === 1 && sl.disp.face === 0, 'and the next skip turns back to the first pair');
    }

    {   // the car's own file (decoded there): same turn, the new cover is a file
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1)); sl.showCarCover('S1', COV + 'a.jpg'); await wait(500);
        const w = watch(c); w.on = true; sl.update(true, song(2)); await wait(30); const ok2 = sl.showCarCover('S2', COV + 'b.jpg');
        await wait(900); w.stop();
        ok(ok2 === true && c.covers().filter((l) => l.op === 1 && l.vis && l.now === COV + 'b.jpg').length === 1 && w.blank === 0, 'the car\'s own file: turned to without a blank', 'blank ' + w.blank);
    }

    {   // no cover within a second: the card turns to the plain tile with the new title; the cover comes later: it turns again
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500); sl.update(true, song(1, art(10))); await wait(300);
        const w = watch(c); w.on = true; w.coatCheck = false;
        const t0 = Date.now(); sl.update(true, song(2, null, 1)); await wait(900);
        ok(nameTitle(sl) === 'S1' && c.covers().filter((l) => l.op === 1 && l.now === 'px10').length === 1, 'under a second: still the old song, whole', nameTitle(sl));
        await wait(180 + 250);
        const tile = c.layer(28)[0];
        ok(tile && tile.op === 1 && tile.vis && sl.flip && sl.flip.to === 2, 'a second in: the card turns to the plain tile', sl.flip ? 'to ' + sl.flip.to : 'no flip');
        await wait(500);
        ok(nameTitle(sl) === 'S2' && sl.disp.face === 2 && c.covers().filter((l) => l.op === 1 && l.vis).length === 1 && c.covers().filter((l) => l.op === 1 && l.vis)[0].now === 'tile', 'the tile is up with the new title', nameTitle(sl));
        ok(c.backs().every((l) => l.op === 0) && c.layer(22)[0].op === 0 && frame(c).op === 0, 'no backdrop, coat or frame under the plain tile');
        ok(w.blank === 0 && w.wrong === 0 && w.both === 0, 'no blank, no wrong card on the way', 'blank ' + w.blank + ' wrong ' + w.wrong + ' both ' + w.both);
        sl.update(true, song(2, art(20), 1)); await wait(1000); w.stop();
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px20').length === 1 && sl.disp.face < 2 && sl.disp.title === 'S2', 'the cover comes later: it turned from the tile to it');
        ok(c.backs().filter((l) => l.op === 1 && l.now === 'px20').length === 1 && c.layer(22)[0].op === 1 && frame(c).op === 1, 'and the backdrop, coat and frame are back with it');
        ok(w.blank === 0 && w.wrong === 0 && w.both === 0, 'still no blank', 'blank ' + w.blank + ' wrong ' + w.wrong + ' both ' + w.both);
        // a skip while the tile is up and again no cover: tile to tile
        sl.update(true, song(3, null, -1)); await wait(2000);
        ok(nameTitle(sl) === 'S3' && sl.disp.title === 'S3' && sl.disp.face === 2, 'no cover for the next song either: the tile turns to itself with the new title');
    }

    {   // fast skips: only the newest song ends up shown, the turns finish before the next starts, nothing blank or mixed
        const c = cluster({ ms: 40 }), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true; w.coatCheck = true;
        for (let t = 2; t <= 9; t++) { sl.update(true, song(t, null, 1)); await wait(25); sl.update(true, song(t, art(t * 10), 1)); await wait(t === 9 ? 10 : 160 + (t % 3) * 60); }
        await wait(2200); w.stop();
        ok(sl.disp && sl.disp.title === 'S9' && !sl.flip && nameTitle(sl) === 'S9', 'fast skips: the newest song is on display', sl.disp && sl.disp.title);
        ok(c.covers().filter((l) => l.op === 1 && l.vis).length === 1 && c.covers().filter((l) => l.op === 1 && l.vis)[0].now === px(9), 'the newest cover whole, one only');
        ok(w.blank === 0 && w.wrong === 0 && w.both === 0 && w.coatDip === 0, 'fast skips: never blank, never a wrong card, never two, the coat whole', 'blank ' + w.blank + ' wrong ' + w.wrong + ' both ' + w.both + ' coat ' + w.coatDip);
    }

    {   // a skip during a turn: it finishes, then the next goes
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true;
        sl.update(true, song(2, art(20))); await wait(200); ok(!!sl.flip, 'a turn is running'); sl.update(true, song(3, art(30))); await wait(150);
        ok(nameTitle(sl) !== 'S3' && sl.flip && sl.flip.title === 'S2', 'a skip during the turn does not touch it');
        await wait(1800); w.stop();
        ok(sl.disp.title === 'S3' && nameTitle(sl) === 'S3' && c.covers().filter((l) => l.op === 1 && l.vis).length === 1 && w.blank === 0 && w.wrong === 0 && w.both === 0, 'then the newest song turns in', 'blank ' + w.blank + ' wrong ' + w.wrong + ' both ' + w.both);
    }

    {   // the full map opens mid-turn: the turn ends at once, everything fades as one, the names are the new song's; closing: back
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        sl.update(true, song(2, art(20))); await wait(250); ok(!!sl.flip, 'mid-turn');
        sl.fade(true); sl.update(true, song(2, art(20))); await wait(350);
        const ups = c.covers().concat(c.backs()).concat(c.layer(22), c.layer(24)).filter((l) => l.vis && l.op > 0.01 && c.width(l) > 0.01);
        ok(!sl.flip && ups.length === 0, 'full map: nothing left up after it faded', ups.length + ' up');
        ok(nameTitle(sl) === 'S2' && Object.keys(c.L).every((i) => Object.keys(c.L[i].anims).length === 0), 'full map: the names are the new song\'s, no key still playing');
        sl.fade(false); sl.update(true, song(2, art(20))); await wait(500);
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px20' && c.width(l) === 1).length === 1 && c.backs().filter((l) => l.op === 1 && l.now === 'px20').length === 1, 'full map closed: the new cover and backdrop, whole');
        // opened while a skip waits for its cover: the old song fades, the new one comes up when the map is closed
        sl.update(true, song(3, null)); await wait(100); sl.fade(true); await wait(350);
        sl.update(true, song(3, art(30))); await wait(400); ok(c.covers().filter((l) => l.vis && l.op > 0.01).length === 0, 'full map open: a skip brings nothing up');
        sl.fade(false); sl.update(true, song(3, art(30))); await wait(700);
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px30').length === 1 && nameTitle(sl) === 'S3', 'then closed: the new song, its cover whole');
    }

    {   // Sport mid-turn: everything hidden, and back without sending again
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        sl.update(true, song(2, art(20))); await wait(250); ok(!!sl.flip, 'mid-turn');
        sl.update(false, song(2, art(20))); await wait(20);
        ok(!sl.flip && c.covers().concat(c.backs(), c.layer(22), c.layer(24)).every((l) => !l.vis) && Object.keys(c.L).every((i) => Object.keys(c.L[i].anims).length === 0), 'Sport: every layer hidden, nothing playing');
        const own = c.cr.own; sl.update(true, song(2, art(20))); await wait(500);
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px20' && c.width(l) === 1).length === 1 && c.cr.own === own && nameTitle(sl) === 'S2', 'back: the new cover whole, not sent again');
        // hidden while a skip waits: back with the new song, never the old one under it
        sl.update(true, song(3, null)); await wait(100); sl.update(false, song(3, null)); await wait(50); sl.update(true, song(3, art(30))); await wait(700);
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px30').length === 1 && nameTitle(sl) === 'S3' && c.covers().filter((l) => l.vis && l.op > 0.01).length === 1, 'hidden while a skip waited: back with the new song only');
    }

    {   // a cluster tool without animate: a crossfade, still never blank; the older one stays whole until the end
        const c = cluster({ animate: false }), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true; w.coatCheck = true;
        sl.update(true, song(2, art(20))); await wait(1200); w.stop();
        ok(sl.disp.title === 'S2' && c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px20').length === 1 && w.blank === 0 && w.coatDip === 0, 'no animate: a crossfade, no blank, the coat whole', 'blank ' + w.blank);
        ok(c.cr.log.filter((e) => e[2].animate).length === 0 && nameTitle(sl) === 'S2', 'no animate: none sent, the names changed');
        // and back to the first backdrop (the one under the other)
        const w2 = watch(c); w2.on = true; sl.update(true, song(3, art(30))); await wait(1200); w2.stop();
        ok(sl.disp.face === 0 && c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px30').length === 1 && w2.blank === 0, 'no animate: and the other way round (the lower layer is the new one)', 'blank ' + w2.blank);
    }

    {   // the cluster starts the keys late: nothing blank (the new card is flat, the old one whole until they play)
        const c = cluster({ lag: 120 }), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true; sl.update(true, song(2, art(20))); await wait(1200); w.stop();
        ok(w.blank === 0 && w.both === 0 && sl.disp.title === 'S2', 'keys that start 120 ms late: still no blank, no two cards', 'blank ' + w.blank + ' both ' + w.both);
    }

    {   // no write counts at all: the turn still comes after the short blind wait
        const c = cluster({ counts: false }), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(1000);
        const w = watch(c); w.on = true; sl.update(true, song(2, art(20))); await wait(1500); w.stop();
        ok(sl.disp.title === 'S2' && w.blank === 0 && c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px20').length === 1, 'no write counts: the turn comes after the short wait', 'blank ' + w.blank);
    }

    {   // a file the cluster refuses mid-skip: the old song stays up, ours takes over and turns in
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true;
        sl.update(true, song(2, null)); await wait(20); sl.showCarCover('S2', COV + 'x.jpg'); sl.refused(false); await wait(100);
        ok(nameTitle(sl) === 'S1' && c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px10').length === 1, 'refused: the last song stays up meanwhile');
        sl.update(true, song(2, art(20))); await wait(1100); w.stop();
        ok(sl.disp.title === 'S2' && c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px20').length === 1 && w.blank === 0, 'refused: ours of the same song turns in', 'blank ' + w.blank);
    }

    {   // the same song's picture again (a new look, the car's file for ours): a short crossfade, the names and card not turned
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true; w.coatCheck = true;
        sl.setLook(Object.assign({}, lookBmw, { zoom: 'blur', zoomAmt: '1.3' })); sl.update(true, song(1, art(10))); await wait(1000); w.stop();
        ok(c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px10').length === 1 && w.blank === 0 && w.coatDip === 0 && c.cr.log.filter((e) => e[2].animate).length === 0, 'a new look: a crossfade, no turn, no blank', 'blank ' + w.blank);
    }

    {   // engine off (no numbers of ours) and the shape off: the turn needs neither
        const c = cluster({}), sl = c.sl; sl.setLook(Object.assign({}, lookBmw, { nums: 'off' })); sl.update(true, song(1, art(10))); await wait(500);
        const w = watch(c); w.on = true; sl.update(true, song(2, art(20))); await wait(1000); w.stop();
        ok(sl.disp.title === 'S2' && w.blank === 0 && c.layer(22)[0].op === 1, 'engine off: the same turn', 'blank ' + w.blank);
        const d = cluster({}), sd = d.sl; sd.setShape('off'); sd.update(true, song(1, art(10))); await wait(500);
        const w2 = watch(d); w2.on = true; sd.update(true, song(2, art(20))); await wait(1000); w2.stop();
        ok(sd.disp.title === 'S2' && w2.blank === 0 && d.backs().every((l) => !l.vis || l.op === 0), 'no backdrop shape: the cover turns alone', 'blank ' + w2.blank);
    }

    {   // the first song of all: no turn, it fades in over the tile
        const c = cluster({}), sl = c.sl; sl.update(true, song(1)); await wait(50);
        sl.update(true, song(1, art(10))); await wait(700);
        ok(c.cr.log.filter((e) => e[2].animate).length === 0 && c.covers().filter((l) => l.op === 1 && l.vis && l.now === 'px10').length === 1, 'the first song fades in, no turn');
        // the bar and names are drawn with the song (the tile is a card of its own once a song is up)
        ok(sl.disp && sl.disp.settled, 'and it is settled on display');
    }

    {   // each song's bar waits for the middle too
        const c = cluster({}), sl = c.sl; sl.setLook(lookBmw); const d = (t) => song(t, art(t * 10), 1, { pos: 1000, dur: 200000, playing: false });
        sl.update(true, d(1)); await wait(500); sl.update(true, d(1)); await wait(1100);
        const bk = sl.barKey; sl.update(true, song(2, art(20), 1, { pos: 5000, dur: 100000 })); await wait(150);
        ok(sl.barKey === bk, 'the bar of the old song stays until the middle', bk);
        await wait(500); sl.update(true, song(2, art(20), 1, { pos: 5000, dur: 100000 }));
        ok(sl.barKey !== bk && /\/100000\//.test(sl.barKey), 'then the new song\'s', sl.barKey);
    }

    console.log(failed ? failed + ' failed' : 'all passed');
    process.exit(failed ? 1 : 0);
})().catch((e) => { console.error(e.stack); process.exit(1); });
