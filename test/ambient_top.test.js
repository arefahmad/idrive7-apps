// Cabin Light: the top (upper lights: dash line, door lines) kept the wrong colour. The car's own effects (turn signal
// light, drive mode change, welcome light) paint the same LEDs, and a still colour is only renewed every 40 s. With the
// turn glow off (0.4.19) nothing repainted after a signal at all. Here the "car" paints the upper lights purple behind
// the app's back, and the test measures how long until they are orange again, and how many writes that took.
const path = require('path'), assert = require('assert');
const APP = path.join(__dirname, '..', 'apps', 'aref_ambient');
const { Control } = require(path.join(APP, 'control.js'));
const { Lights, RENEW_MS } = require(path.join(APP, 'lights.js'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0;
const check = (ok, name, d) => { console.log((ok ? 'ok   ' : 'FAIL ') + name + (d ? '  (' + d + ')' : '')); if (!ok) fails++; };
const SCENE = { kind: 'solid', upper: { rgb: [255, 150, 0], bright: 100 }, lower: { rgb: [0, 50, 255], bright: 100 }, speed: 2 };
const ORANGE = '255,150,0/100', BLUE = '0,50,255/100', PURPLE = '150,0,200/100';
const LIGHTS = [
    { bus: 0, nad: 1, part: 'lower', name: 'Passenger front door pocket', x: 0.91, y: 0.44 }, { bus: 0, nad: 2, part: 'upper', name: 'Passenger front door line', x: 0.94, y: 0.24 },
    { bus: 0, nad: 3, part: 'lower', name: 'Footwell passenger rear', x: 0.71, y: 0.54 }, { bus: 1, nad: 1, part: 'upper', name: 'Dash line centre', x: 0.5, y: 0.15 },
    { bus: 1, nad: 2, part: 'upper', name: 'Dash line driver', x: 0.2, y: 0.15 }, { bus: 1, nad: 3, part: 'lower', name: 'Footwell driver front', x: 0.29, y: 0.2 },
    { bus: 1, nad: 4, part: 'upper', name: 'Driver front door line', x: 0.06, y: 0.24 }, { bus: 1, nad: 5, part: 'lower', name: 'Driver front door pocket', x: 0.09, y: 0.44 }];
const UPPER = LIGHTS.filter((l) => l.part === 'upper').map((l) => l.name);
function cabin(settings) {
    const store = Object.assign({ on: true, follow: true, look: SCENE }, settings), model = {}, writes = [], logs = [];
    const lights = new Lights({ diag: { physical: async () => { await wait(2); return [0x6e]; } }, log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) }, known: LIGHTS, checkMs: 150 });
    const next = lights._next.bind(lights);
    lights._next = () => {
        const w = next();
        if (w) { writes.push(Date.now()); w.lights.forEach((l) => { model[l.name] = w.off ? null : w.want.rgb.join() + '/' + w.want.bright; }); }
        return w;
    };
    const c = new Control({ settings: { get: (k) => store[k], set: (k, v) => { store[k] = v; } }, lights, log: { info() {}, warn() {} } });
    lights.show(SCENE);
    return { c, lights, model, writes, logs, store };
}
// the car's effect: the upper lights purple (the app is not told)
const carPaints = (h) => UPPER.forEach((n) => { h.model[n] = PURPLE; });
const wrongTop = (h) => UPPER.filter((n) => h.model[n] !== ORANGE);
const lowerOk = (h) => LIGHTS.filter((l) => l.part === 'lower').every((l) => h.model[l.name] === BLUE);

(async () => {
    // the app alone would leave it: the renewal is RENEW_MS away
    check(RENEW_MS >= 40000, 'still colours are renewed only every ' + RENEW_MS / 1000 + ' s (the gap the repaint closes)');

    // 0. the "off" told twice, and a second signal soon after the first: neither leaves the top wrong
    {
        const h = cabin({ turnGlow: false, hazardRed: false }); await wait(600);
        h.c.turn('left'); carPaints(h); h.c.turn(null); await wait(200); h.c.turn(null); await wait(1900);
        check(!wrongTop(h).length, 'off told twice: still repainted'); await wait(1600);
        h.c.turn('right'); carPaints(h); h.c.turn(null); await wait(9500);
        check(!wrongTop(h).length, 'a second signal soon after: repainted too', wrongTop(h).join()); h.c.stop(); h.lights.stop && h.lights.stop();
    }
    // 1. a turn signal, glow OFF (his settings): the car's turn light paints the top purple; it is orange again after the signal
    {
        const h = cabin({ turnGlow: false, hazardRed: false });
        await wait(600);
        check(wrongTop(h).length === 0 && lowerOk(h), 'start: top orange, bottom blue');
        h.c.turn('left'); await wait(200); carPaints(h); await wait(300); h.c.turn(null);
        const t0 = Date.now(), n = h.writes.length;
        check(wrongTop(h).length === UPPER.length, 'the car has painted the top the wrong colour');
        while (wrongTop(h).length && Date.now() - t0 < 6000) await wait(20);
        const fixed = Date.now() - t0;
        check(wrongTop(h).length === 0 && lowerOk(h), 'turn signal, glow off: the top is put right, the bottom left alone', fixed + ' ms after the signal ended');
        check(fixed <= 2600, 'put right within 2.6 s (was: up to ' + RENEW_MS / 1000 + ' s)', fixed + ' ms');
        carPaints(h); await wait(1900);       // the car's effect runs on a moment: the second repaint
        check(wrongTop(h).length === 0, 'the car\'s effect running on after the first repaint is covered by the second');
        await wait(300);
        check(h.writes.length - n <= 2 * UPPER.length + 2, 'a signal costs at most two writes per upper light', (h.writes.length - n) + ' writes');
        // many turns in a row: not a repaint each time
        const m = h.writes.length;
        for (let i = 0; i < 3; i++) { h.c.turn('right'); await wait(100); h.c.turn(null); await wait(1700); }
        await wait(1700);
        check(h.writes.length - m <= UPPER.length + 1, 'signals closer than the gap are not each repainted', (h.writes.length - m) + ' writes');
        h.c.stop(); h.lights.stop();
    }
    // 2. a driving mode change: the car's mode effect lands after our write; repainted 2.5 s later
    {
        const h = cabin({});
        await wait(600);
        h.c.mode('sport'); await wait(100); h.c.mode('comfort'); await wait(600);
        carPaints(h);
        const t0 = Date.now();
        while (wrongTop(h).length && Date.now() - t0 < 6000) await wait(20);
        check(wrongTop(h).length === 0 && lowerOk(h), 'driving mode change: the top is put right', (Date.now() - t0) + ' ms');
        h.c.stop(); h.lights.stop();
    }
    // 3. the body module does not answer 4 times: a pause of 4 s (was 10 s), then every light again, and it says so
    {
        let fail = true, calls = 0;
        const logs = [];
        const lights = new Lights({ diag: { physical: async () => { calls++; await wait(2); return fail ? null : [0x6e]; } }, log: { info: (m) => logs.push(m), warn: (m) => logs.push(m) }, known: LIGHTS, checkMs: 150 });
        lights.show(SCENE);
        await wait(300);
        check(logs.some((m) => /pausing 4 s, then every light again/.test(m)), 'no answer: the log says how long the pause lasts and what follows', logs.join(' | '));
        const c0 = calls; fail = false;
        await wait(4400);
        check(logs.some((m) => /writing again after the pause/.test(m)), 'the log says when it goes on');
        check(calls - c0 >= LIGHTS.length && lights._last.size === LIGHTS.length, 'after the pause every light is written', (calls - c0) + ' writes');
        lights.stop();
    }
    if (fails) { console.log(fails + ' failed'); process.exit(1); } else { console.log('all passed'); process.exit(0); }
})().catch((e) => { console.error(e.stack || e); process.exit(1); });
