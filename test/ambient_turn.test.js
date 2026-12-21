// Cabin Light: after the turn signal, every light gets our colour again (Dec 21, Aref: with the car's own turn-signal
// light on, the upper lights went purple and then mixed to peach while ours was orange; a still colour was only
// renewed every 40 s). Lights.refresh() marks every light due; the Control calls it when the signal ends, and again.
const path = require('path'), assert = require('assert');
const APP = path.join(__dirname, '..', 'apps', 'aref_ambient');
const Module = require('module'), orig = Module._resolveFilename;
Module._resolveFilename = function (req, parent, ...a) { if (req.indexOf('./kit/') === 0) return orig.call(this, path.join(__dirname, '..', 'kit', 'runtime', req.slice(6) + '.js'), parent, ...a); return orig.call(this, req, parent, ...a); };
const { Control } = require(path.join(APP, 'control.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, name, d) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (d ? '  (' + d + ')' : '')); if (!ok) fails++; };
(async () => {
    const store = { turnGlow: true, on: true };
    const refreshes = [];
    const t0 = Date.now();
    const lights = { lights: [], overlay() {}, carOwn() {}, show() {}, carColour() {}, refresh() { refreshes.push(Date.now() - t0); } };
    const c = new Control({ settings: { get: (k) => store[k], set: (k, v) => { store[k] = v; } }, lights, log: { info() {}, warn() {} } });
    c.turn('left'); await wait(400); c.turn(null);            // a blink off: the glow holds 1.3 s
    await wait(600); c.turn('left'); await wait(200); c.turn(null);   // blinking on
    await wait(1100);
    check(refreshes.length === 0, 'no repaint while the signal still blinks', refreshes.join());
    await wait(400);
    check(refreshes.length === 1 && refreshes[0] >= 2400, 'every light ours again once the signal is over', refreshes.join() + ' ms');
    await wait(1700);
    check(refreshes.length === 2, '... and once more a moment later (the car\'s effect may run on)', refreshes.join() + ' ms');
    // the real Lights: refresh() makes every light's last write due again, colours unchanged
    const { Lights } = require(path.join(APP, 'lights.js'));
    const L = Object.create(Lights.prototype);
    L._last = new Map([[{ n: 1 }, { rgb: [255, 150, 0], bright: 100, at: 123, hold: 60 }], [{ n: 2 }, { rgb: [0, 50, 255], bright: 100, at: 456, hold: 60 }]]);
    let kicked = 0; L._kick = () => { kicked++; };
    L.refresh();
    const vals = [...L._last.values()];
    check(vals.every((v) => v.at === -Infinity) && vals[0].rgb[1] === 150 && vals[1].rgb[2] === 255 && kicked === 1, 'Lights.refresh(): every light due, colours kept');
    if (fails) { console.log(fails + ' failed'); process.exit(1); } else { console.log('all passed'); process.exit(0); }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
