// ETA Bar music widget: the time and bar each second, sent as changed columns only (Dec 20).
// The cluster keeps the picture and writes each part in; after every second it must equal a whole redraw.
const path = require('path'), Module = require('module'), R = path.join(__dirname, '..');
const orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) { if (req.indexOf('./kit/') === 0) return orig.call(this, path.join(R, 'kit/runtime', req.slice(6) + '.js'), parent, ...a); return orig.call(this, req, parent, ...a); };
const S = require(path.join(R, 'apps/aref_eta/eta/slot.js'));
const assert = require('assert');
const fonts = { bold: 'bold', med: 'label' };
const W = 380;
let fails = 0;
const styles = [{ w: 300, h: 6, time: 'right', ends: 'blade' }, { w: 180, h: 3, time: 'right', ends: 'round' }, { w: 240, h: 9, time: 'above', ends: 'blade' }, { w: 140, h: 6, time: 'above', ends: 'square' }];
styles.forEach((st) => {
    let screen = null, bytes = 0;
    const slot = Object.create(S.Slot.prototype);
    slot.bar = 1;
    slot.cr = { pixels: (ref, rects, px) => {
        if (!rects) { screen = Buffer.from(px); return; }
        const r = rects[0];
        for (let y = 0; y < r.h; y++) px.copy(screen, ((r.y + y) * W + r.x) * 4, y * r.w * 4, (y + 1) * r.w * 4);
        bytes += px.length;
    } };
    let ok = true;
    for (let s = 0; s <= 240; s++) {
        const px = S.drawBar({ pos: s * 1000, dur: 212000 }, fonts, st);
        slot._sendBar(px, s === 0);
        if (!screen.equals(px)) { ok = false; break; }
    }
    const name = JSON.stringify(st);
    if (ok) console.log('ok   ' + name + ': matches a whole redraw every second, ' + (bytes / 240 / 1024).toFixed(1) + ' KB a second');
    else { fails++; console.log('FAIL ' + name + ': the cluster\'s copy differs from a whole redraw'); }
});
// content(): counts on from the car's last report while playing, not while paused
const now = 1e12;
const c1 = S.content('music', {}, now, { title: 'A', position: 30000, positionAt: now - 3400, playing: true, duration: 200000 }, null);
const c2 = S.content('music', {}, now, { title: 'A', position: 30000, positionAt: now - 3400, playing: false, duration: 200000 }, null);
const c3 = S.content('music', {}, now, { title: 'A', position: 199000, positionAt: now - 9000, playing: true, duration: 200000 }, null);
try { assert.strictEqual(c1.music.pos, 33000); assert.strictEqual(c2.music.pos, 30000); assert.strictEqual(c3.music.pos, 200000); console.log('ok   position counts on while playing (33 s), holds when paused (30 s), stops at the end'); }
catch (e) { fails++; console.log('FAIL position: ' + e.message); }
if (fails) { console.log(fails + ' failed'); process.exit(1); } else console.log('all passed');
