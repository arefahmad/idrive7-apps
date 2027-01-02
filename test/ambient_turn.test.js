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
// Turn signals with the real Control and the real Lights (a fake light bus): what every light shows, and every write.
const fs = require('fs'), os = require('os');
const { Lights } = require(path.join(APP, 'lights.js'));
const SCENE = { kind: 'solid', upper: { rgb: [120, 60, 255], bright: 80 }, lower: { rgb: [120, 60, 255], bright: 80 }, speed: 2 };
const LIGHTS = [
    { bus: 0, nad: 1, name: 'Driver front door line', x: 0.06, y: 0.24 }, { bus: 0, nad: 2, name: 'Passenger front door line', x: 0.94, y: 0.24 },
    { bus: 0, nad: 3, name: 'Driver rear door line', x: 0.06, y: 0.54 }, { bus: 0, nad: 4, name: 'Passenger rear door line', x: 0.94, y: 0.54 },
    { bus: 1, nad: 1, name: 'Dash line centre', x: 0.5, y: 0.1 }, { bus: 1, nad: 2, name: 'Footwell driver front (lower)', x: 0.29, y: 0.2 },
    { bus: 1, nad: 3, name: 'Footwell passenger front (lower)', x: 0.71, y: 0.2 }];
// a cabin: every light's colour as the car shows it (null: the car's own), updated by each write that is acknowledged
function cabin(settings, o) {
    o = o || {};
    const store = Object.assign({ on: true }, settings), model = {}, writes = [];
    const lights = new Lights({ diag: { physical: async () => { await wait(2); return [0x6e]; } }, log: { info() {}, warn() {} }, known: LIGHTS, checkMs: 150 });
    const next = lights._next.bind(lights);
    lights._next = () => {
        const w = next();
        if (w) { writes.push({ t: Date.now(), off: !!w.off, n: w.lights.length }); w.lights.forEach((l) => { model[l.name] = w.off ? null : w.want.rgb.join() + '/' + w.want.bright; }); }
        return w;
    };
    if (o.music) { lights.music = () => ({ k: 0.8 }); }
    const c = new Control({ settings: { get: (k) => store[k], set: (k, v) => { store[k] = v; } }, lights, log: { info() {}, warn() {} } });
    lights.show(SCENE);
    return { c, lights, model, writes, store };
}
const snap = (m) => JSON.stringify(Object.keys(m).sort().map((k) => [k, m[k]]));
// the real Settings class of kit/runtime/mgu.js (the file itself needs the car's SDK): its source, run here
const settingsClass = (dir) => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'kit', 'runtime', 'mgu.js'), 'utf8');
    const i = src.indexOf('class Settings {'), j = src.indexOf('\n}\n', i) + 2;
    return new Function('fs', 'path', 'DATA_DIR', 'log', 'return ' + src.slice(i, j))(fs, path, dir, { info() {}, warn() {}, error() {} });
};
async function more() {
    const spec = JSON.parse(fs.readFileSync(path.join(APP, 'app.json'), 'utf8')), item = (k) => spec.settings.find((s) => s.key === k);
    check(item('turnGlow').default === false && item('hazardRed').default === false, 'off by default: turnGlow and hazardRed');
    check(item('turnGlow').reset === 1 && item('hazardRed').reset === 1, 'a one-time reset on both (a saved "on" goes off once)');

    // the migration: a saved "on" goes off once; a later "on" is kept
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cabin-'));
    fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ turnGlow: true, hazardRed: true, doorRed: true, look: 'x' }));
    const make = () => { const S = settingsClass(dir); return new S(spec.settings); };
    const s1 = make();
    check(s1.get('turnGlow') === false && s1.get('hazardRed') === false, 'migration: the saved "on" is off after the update');
    check(s1.get('doorRed') === true && s1.get('look') === 'x', 'migration: other settings kept');
    s1.set('turnGlow', true);
    check(make().get('turnGlow') === true, 'migration: he can turn it on again, and it stays on');

    // off (the default, and after the migration): a turn signal shows nothing of ours (no glow, no overlay, nothing written
    // while it runs); the car's own turn light still paints the upper lights, so they are written again once it is over
    {
        const h = cabin({});
        await wait(500);
        const before = snap(h.model), n = h.writes.length;
        h.c.turn('left'); await wait(300); h.c.turn(null); await wait(200); h.c.turn('both'); await wait(300); h.c.turn('right'); await wait(200);
        check(h.writes.length === n && snap(h.model) === before && !(h.lights._overs && h.lights._overs.size), 'off: while signals run nothing is written and no overlay is left', (h.writes.length - n) + ' writes');
        h.c.turn(null); await wait(2800);
        check(snap(h.model) === before && !(h.lights._overs && h.lights._overs.size), 'off: the colours are the look after the signal, no overlay');
        h.c.stop(); h.lights.stop();
    }
    // off, no scene (the car's own colour): still nothing, no give-back either
    {
        const h = cabin({}); h.lights.scene = null; h.lights._release = []; h.lights._checks = 0; await wait(300);
        const n = h.writes.length;
        h.c.turn('left'); await wait(200); h.c.turn(null); await wait(1800);
        check(h.writes.length === n, 'off, the car\'s own colour: nothing written on a signal');
        h.c.stop(); h.lights.stop();
    }
    // on: the glow is one overlay on that side's door lines only; the rest keep the scene; exact colours back
    const SC = '120,60,255/80';
    {
        const h = cabin({ turnGlow: true });
        await wait(500);
        const before = snap(h.model);
        h.c.turn('left'); await wait(500);
        const lit = Object.keys(h.model).filter((k) => h.model[k] !== SC);
        check(lit.length === 2 && lit.every((k) => /^Driver (front|rear) door line$/.test(k)), 'on: only the signal side\'s door lines glow', lit.join(' | '));
        h.c.turn(null); await wait(2500);
        check(snap(h.model) === before, 'on: the exact previous colours after the signal');
        h.c.stop(); h.lights.stop();
    }
    // on: fast toggles (left, right, off, left, off...) end on the exact colours, nothing left half set
    {
        const h = cabin({ turnGlow: true });
        await wait(500);
        const before = snap(h.model);
        const seq = ['left', null, 'left', 'right', null, 'right', 'left', null, 'left', null];
        for (const x of seq) { h.c.turn(x); await wait(60); }
        await wait(3000);
        check(snap(h.model) === before && !h.lights._overs.size, 'on: fast toggles end with the exact previous colours, no overlay left');
        h.c.stop(); h.lights.stop();
    }
    // on: hazards (both sides), then lane-change taps (three short blinks)
    {
        const h = cabin({ turnGlow: true });
        await wait(500);
        const before = snap(h.model);
        h.c.turn('both'); await wait(500);
        const lit = Object.keys(h.model).filter((k) => h.model[k] !== SC);
        check(lit.length === 4, 'on: hazards glow both sides\' door lines', lit.length + ' lights');
        h.c.turn(null); await wait(2500);
        check(snap(h.model) === before, 'on: exact colours after the hazards');
        for (let i = 0; i < 3; i++) { h.c.turn('right'); await wait(150); h.c.turn(null); await wait(250); }
        await wait(3000);
        check(snap(h.model) === before, 'on: exact colours after lane-change taps');
        h.c.stop(); h.lights.stop();
    }
    // on: writes while the glow stays on are slow (a steady colour is not rewritten like a moving scene)
    {
        const h = cabin({ turnGlow: true });
        await wait(500); h.c.turn('left'); await wait(300);
        const n = h.writes.length, t = Date.now();
        await wait(2500);
        check(h.writes.length - n <= 2, 'on: a steady glow is not rewritten every frame', (h.writes.length - n) + ' writes in ' + (Date.now() - t) + ' ms');
        h.c.stop(); h.lights.stop();
    }
    // on, with music sync running: the signal ends with the music's lights back, no glow left
    {
        const h = cabin({ turnGlow: true }, { music: true });
        h.lights.musicPlan = null;
        await wait(500);
        h.c.turn('left'); await wait(500); h.c.turn(null); await wait(2500);
        const left = Object.keys(h.model).filter((k) => h.model[k] === GLOWV);
        check(left.length === 0, 'on, music running: no glow colour left after the signal', left.join(','));
        h.c.stop(); h.lights.stop();
    }
    // on: the app stops mid-signal: the glow comes off, no repaint timer left
    {
        const h = cabin({ turnGlow: true });
        await wait(500); h.c.turn('left'); await wait(400);
        h.c.stop(); await wait(600);
        const n = h.writes.length;
        await wait(3000);
        check(!h.lights._overs.size && h.writes.length - n <= 2 && !h.c._turnOff && Object.keys(h.model).every((k) => h.model[k] !== GLOWV), 'on: app stop mid-signal: glow off, nothing left running');
        h.lights.stop();
    }
}
const GLOWV = '255,110,0/100';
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
    await more();
    if (fails) { console.log(fails + ' failed'); process.exit(1); } else { console.log('all passed'); process.exit(0); }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
