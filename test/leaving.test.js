'use strict';
// Leaving Check (apps/aref_leaving/leaving.js), with fake signals and a fake clock:
//   /opt/node8/node-v8.16.2-linux-x64/bin/node -r ./tools/node8_shim.js test/leaving.test.js
const assert = require('assert');
const path = require('path');
const { Leaving, windowNumber, windowEnum, roofOf, openOf } = require(path.join(__dirname, '..', 'apps', 'aref_leaving', 'leaving.js'));

const tests = [];
const test = (name, fn) => tests.push([name, fn]);
const S = 1000;
const CFG = { host: 'home.example', path: '/car/event', key: 'k1' };

/** A Leaving with a fake clock, a fake homelab (answers: 'ok' | 'fail' | 'down') and the car parked after a drive. */
function rig(o) {
    o = o || {};
    const r = { t: 1000000, posts: [], answer: 'ok', cfg: o.cfg === undefined ? CFG : o.cfg, set: { on: true, skipRoof: false }, saved: [] };
    r.lv = new Leaving({
        request: (m, host, p, headers, body) => {
            r.posts.push({ m: m, host: host, path: p, headers: headers, body: JSON.parse(body), at: r.t });
            if (r.answer === 'down') return Promise.reject(new Error('offline'));
            return Promise.resolve({ status: r.answer === 'ok' ? 200 : 503 });
        },
        readConfig: () => r.cfg, setting: (k) => r.set[k], store: { load: () => null, save: (s) => r.saved.push(s) },
    });
    r.car = (speed, rpm) => r.lv.feedCar({ speed: speed, rpm: rpm }, r.t);
    r.drive = () => { r.car(60, 2000); r.t += 5 * S; r.car(0, 0); r.t += 5 * S; };    // a drive, then parked with the engine off
    r.body = (v) => r.lv.ingest('central', v, r.t);
    r.win = (sfx, pos, status) => { const m = {}; m['positionWindowRegulator' + sfx] = pos; m['statusPositionWindowRegulator' + sfx] = status; r.lv.ingest('w' + sfx, m, r.t); };
    r.door = (open) => r.body({ statusDoorSwitchDRD: open ? 'FAT_IST_OFFEN' : 'FAT_IST_GESCHLOSSEN' });
    r.cycle = () => { r.door(true); r.t += 3 * S; r.door(false); };      // the driver gets out and shuts the door
    r.tick = async (s) => { for (let i = 0; i < s; i++) { r.t += S; await r.lv.tick(r.t); } };
    return r;
}
const shutAll = (r) => {
    r.body({ statusDoorSwitchDRD: 0, statusDoorSwitchPSD: 0, statusDoorSwitchDRDR: 0, statusDoorSwitchPSDR: 0, statusContactBonnet: 'MOTORHAUBE_GESCHLOSSEN', statusContactBootLid: 'HK_IST_GESCHLOSSEN' });
    ['DRD', 'PSD', 'DRDR', 'PSDR'].forEach((s) => r.win(s, 0, 'FENSTER_GESCHLOSSEN'));
};

test('a partly open window is posted at once, with the open things and the time', async () => {
    const r = rig();
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG');
    r.drive();
    r.cycle(); await Promise.resolve();
    assert.strictEqual(r.posts.length, 1);
    const p = r.posts[0];
    assert.deepStrictEqual([p.m, p.host, p.path, p.headers['X-Car-Key']], ['POST', 'home.example', '/car/event', 'k1']);
    assert.deepStrictEqual(p.body.open, ['driver rear window']);
    assert.strictEqual(p.body.type, 'leaving');
    assert.strictEqual(typeof p.body.at, 'number');
    await r.tick(1);
    assert.strictEqual(r.posts.length, 1, 'sent: no retry');
    assert.strictEqual(r.lv.snapshot().last.result, 'sent');
});

test('the driver window dropped by its own door (no window frame) is not told; left open it is, after a few seconds', async () => {
    let r = rig(); shutAll(r); r.drive();
    r.door(true); r.win('DRD', 2, 'ZWISCHENSTELLUNG'); r.t += 3 * S; r.door(false); await Promise.resolve(); await r.tick(60);
    assert.strictEqual(r.posts.length, 0, 'the drop alone, even if the car never says it went back up');
    r = rig(); shutAll(r); r.drive();
    r.door(true); r.win('DRD', 9, 'ZWISCHENSTELLUNG'); r.t += 3 * S; r.door(false); await r.tick(2); r.win('DRD', 0, 'FENSTER_GESCHLOSSEN'); await r.tick(60);
    assert.strictEqual(r.posts.length, 0, 'a bigger reading that goes back up in time');
    r = rig(); shutAll(r); r.win('DRD', 30, 'ZWISCHENSTELLUNG'); r.drive(); r.cycle(); await r.tick(5);
    assert.strictEqual(r.posts.length, 0); await r.tick(5);
    assert.deepStrictEqual(r.posts[0].body.open, ['driver front window']);
});

test('a front window with something else open: the trunk still gets its 25 s, a rear window waits for the front one', async () => {
    let r = rig(); shutAll(r); r.win('DRD', 30, 'ZWISCHENSTELLUNG'); r.body({ statusContactBootLid: 1 }); r.drive(); r.cycle(); await r.tick(20);
    assert.strictEqual(r.posts.length, 0, 'still loading the trunk'); r.body({ statusContactBootLid: 0 }); await r.tick(6); assert.deepStrictEqual(r.posts[0].body.open, ['driver front window']);
    r = rig(); shutAll(r); r.win('DRDR', 30, 'ZWISCHENSTELLUNG'); r.drive(); r.door(true); r.win('DRD', 9, 'ZWISCHENSTELLUNG'); r.t += 3 * S; r.door(false); await r.tick(2);
    r.win('DRD', 0, 'FENSTER_GESCHLOSSEN'); await r.tick(8); assert.deepStrictEqual(r.posts.map((p) => p.body.open), [['driver rear window']]);
});

test('doors, hood, trunk and sunroof are named; the driver door itself never is', async () => {
    const r = rig();
    shutAll(r);
    r.body({ statusDoorSwitchPSD: 1, statusContactBonnet: 'MOTORHAUBE_OFFEN', statusContactBootLid: 1 });
    r.lv.ingest('roof', { positionSHD: 40, statusPositionSHD: 'SHD_OFFEN' }, r.t);
    r.drive(); r.cycle(); await Promise.resolve();
    assert.deepStrictEqual(r.posts[0].body.open, ['passenger door', 'sunroof', 'hood', 'trunk']);
});

test('ignore the sunroof leaves it out', async () => {
    const r = rig();
    shutAll(r); r.set.skipRoof = true;
    r.lv.ingest('roof', { statusPositionSHD: 2 }, r.t);
    r.drive(); r.cycle(); await Promise.resolve();
    assert.strictEqual(r.posts.length, 0);
});

test('values the car never sent or called invalid are unknown: never shut, never open, no ping', async () => {
    const r = rig();
    assert.strictEqual(r.lv.stateOf('win.DRDR'), 'unknown');
    assert.strictEqual(r.lv.stateOf('trunk'), 'unknown');
    r.body({ statusDoorSwitchPSD: 'BEIFAHRERTUER_IST_OFFEN', statusDoorSwitchDRDR: 'SIGNAL_UNGUELTIG', statusDoorSwitchPSDR: 2, statusContactBonnet: 3 });
    r.win('PSD', 255, 'SIGNAL_UNGUELTIG'); r.win('PSDR', 200, 3);
    assert.strictEqual(r.lv.stateOf('door.DRDR'), 'unknown');
    assert.strictEqual(r.lv.stateOf('door.PSDR'), 'unknown');
    assert.strictEqual(r.lv.stateOf('hood'), 'unknown');
    assert.strictEqual(r.lv.stateOf('win.PSD'), 'unknown');
    assert.strictEqual(r.lv.stateOf('win.PSDR'), 'unknown');
    assert.strictEqual(r.lv.stateOf('door.PSD'), 'open');
    r.body({ statusDoorSwitchPSD: 'BEIFAHRERTUER_IST_GESCHLOSSEN' });
    r.drive(); r.cycle(); await Promise.resolve();
    assert.strictEqual(r.posts.length, 0, 'nothing is known to be open');
    const last = r.lv.snapshot().last;
    assert.strictEqual(last.result, 'nothing open');
    assert.ok(last.unknown > 0);
    assert.ok(r.lv.snapshot().rows.every((x) => x.state !== 'shut' || ['door.DRD', 'door.PSD'].indexOf(x.id) >= 0));
});

test('the decoders: window numbers and names, doors, sunroof', () => {
    assert.deepStrictEqual([0, 1, 50, 51, 149, 150, 255, -1, NaN, null].map(windowNumber), ['shut', 'open', 'open', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown', 'unknown']);
    assert.deepStrictEqual(['FENSTER_OFFEN', 'ZWISCHENSTELLUNG', 'FENSTER_GESCHLOSSEN', 'SIGNAL_UNGUELTIG', 2, 1, 0, 3].map(windowEnum), ['open', 'open', 'shut', 'unknown', 'open', 'open', 'shut', 'unknown']);
    assert.deepStrictEqual([1, 'HK_IST_OFFEN', 0, 'MOTORHAUBE_GESCHLOSSEN', 2, 3, 'SIGNAL_UNGUELTIG', undefined].map(openOf), ['open', 'open', 'shut', 'shut', 'unknown', 'unknown', 'unknown', 'unknown']);
    assert.deepStrictEqual(['SHD_OFFEN', 'ZWISCHENSTELLUNG', 'SHD_NICHT_GEOEFFNET', 'SIGNAL_UNGUELTIG', 1, 2, 0, 3].map(roofOf), ['open', 'open', 'shut', 'unknown', 'open', 'open', 'shut', 'unknown']);
});

test('all shut: no ping, and the check is on the page', async () => {
    const r = rig();
    shutAll(r); r.lv.ingest('roof', { statusPositionSHD: 'SHD_NICHT_GEOEFFNET' }, r.t);
    r.drive(); r.cycle(); await r.tick(30);
    assert.strictEqual(r.posts.length, 0);
    assert.strictEqual(r.lv.snapshot().last.result, 'nothing open');
});

test('one ping per parking; driving again re-arms it', async () => {
    const r = rig();
    shutAll(r); r.win('PSDR', 30, 'ZWISCHENSTELLUNG');
    r.drive(); r.cycle(); await r.tick(1);
    assert.strictEqual(r.posts.length, 1);
    r.cycle(); await r.tick(5); r.cycle(); await r.tick(5);
    assert.strictEqual(r.posts.length, 1, 'the door again at the same parking');
    r.drive(); r.cycle(); await r.tick(1);
    assert.strictEqual(r.posts.length, 2, 'a new parking');
});

test('no ping without a drive before, with the engine running, or switched off', async () => {
    let r = rig(); shutAll(r); r.win('PSD', 30, 'ZWISCHENSTELLUNG');
    r.car(0, 0); r.cycle(); await r.tick(1);
    assert.strictEqual(r.posts.length, 0, 'no drive');
    r = rig(); shutAll(r); r.win('PSD', 30, 'ZWISCHENSTELLUNG');
    r.car(60, 2000); r.t += 5 * S; r.car(0, 800); r.cycle(); await r.tick(1);
    assert.strictEqual(r.posts.length, 0, 'engine running');
    r = rig(); shutAll(r); r.win('PSD', 30, 'ZWISCHENSTELLUNG'); r.set.on = false;
    r.drive(); r.cycle(); await r.tick(1);
    assert.strictEqual(r.posts.length, 0, 'switched off');
});

test('the door must go open and then closed: closed alone does nothing', async () => {
    const r = rig();
    shutAll(r); r.win('PSD', 30, 'ZWISCHENSTELLUNG');
    r.drive(); r.door(false); await r.tick(1);
    assert.strictEqual(r.posts.length, 0);
});

test('a failed post is tried every 10 s for 3 min, then dropped', async () => {
    const r = rig();
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG'); r.answer = 'down';
    r.drive(); r.cycle(); await r.tick(1);
    const t0 = r.posts[0].at;
    await r.tick(400);
    const gaps = r.posts.map((p) => p.at - t0);
    assert.strictEqual(r.posts.length, 18, 'tries at 0, 10, ... 170 s');
    assert.ok(gaps.every((g, i) => i === 0 || g - gaps[i - 1] >= 10 * S));
    assert.ok(gaps[gaps.length - 1] < 180 * S);
    assert.strictEqual(r.lv.snapshot().pending, false);
    r.cycle(); await r.tick(30);
    assert.strictEqual(r.posts.length, 18, 'dropped for this parking: no new ping');
});

test('retry until the phone is back: the first answer ends it', async () => {
    const r = rig();
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG'); r.answer = 'down';
    r.drive(); r.cycle(); await r.tick(25);
    assert.strictEqual(r.posts.length, 3);
    r.answer = 'ok'; await r.tick(10);
    assert.strictEqual(r.posts.length, 4);
    await r.tick(100);
    assert.strictEqual(r.posts.length, 4);
    r.answer = 'fail';      // a 503 from the homelab also counts as failed
    const q = rig(); shutAll(q); q.win('DRDR', 20, 2); q.answer = 'fail';
    q.drive(); q.cycle(); await q.tick(31);
    assert.strictEqual(q.posts.length, 4);
});

test('everything shut before it was sent: the ping is dropped', async () => {
    const r = rig();
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG'); r.answer = 'down';
    r.drive(); r.cycle(); await r.tick(15);
    assert.strictEqual(r.posts.length, 2);
    r.win('DRDR', 0, 'FENSTER_GESCHLOSSEN');          // he closes it from the key or the app
    await r.tick(60);
    assert.strictEqual(r.posts.length, 2);
    assert.strictEqual(r.lv.snapshot().pending, false);
});

test('one of two shut before it was sent: the next try carries what is still open', async () => {
    const r = rig();
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG'); r.win('PSDR', 20, 'ZWISCHENSTELLUNG'); r.answer = 'down';
    r.drive(); r.cycle(); await r.tick(1);
    assert.deepStrictEqual(r.posts[0].body.open, ['driver rear window', 'passenger rear window']);
    r.win('DRDR', 0, 'FENSTER_GESCHLOSSEN'); r.answer = 'ok'; await r.tick(10);
    assert.deepStrictEqual(r.posts[1].body.open, ['passenger rear window']);
    assert.strictEqual(r.posts[1].body.at, r.posts[0].body.at);
});

test('driving off again drops a ping still waiting', async () => {
    const r = rig();
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG'); r.answer = 'down';
    r.drive(); r.cycle(); await r.tick(5);
    r.car(40, 1500); await r.tick(60);
    assert.strictEqual(r.posts.length, 1);
});

test('no car_event.json: nothing is posted and the page says not linked', async () => {
    const r = rig({ cfg: null });
    shutAll(r); r.win('DRDR', 20, 'ZWISCHENSTELLUNG');
    r.drive(); r.cycle(); await r.tick(30);
    assert.strictEqual(r.posts.length, 0);
    const s = r.lv.snapshot();
    assert.strictEqual(s.linked, false);
    assert.strictEqual(s.last.result, 'not linked');
});

test('the second door message and the window numbers: any open wins, a number is a window', async () => {
    const r = rig();
    shutAll(r);
    r.lv.ingest('central2', { statusDoorSwitchPSDR: 1, statusContactBootLid2: 'KLAPPE_2_OFFEN' }, r.t);
    r.win('DRD', 12, 255);
    assert.strictEqual(r.lv.stateOf('door.PSDR'), 'open');
    assert.strictEqual(r.lv.stateOf('trunk'), 'open');
    assert.strictEqual(r.lv.stateOf('win.DRD'), 'open');
    r.drive(); r.cycle(); await r.tick(26);
    assert.deepStrictEqual(r.posts[0].body.open, ['passenger rear door', 'driver front window', 'trunk']);
});

test('the drove flag survives a restart (the head unit restarts apps)', async () => {
    const r = rig();
    r.car(50, 2000);
    assert.deepStrictEqual(r.saved[0], { drove: true });
    const lv = new Leaving({ request: () => Promise.resolve({ status: 200 }), readConfig: () => CFG, setting: () => true, store: { load: () => ({ drove: true }), save() {} } });
    assert.strictEqual(lv.drove, true);
});

test('a passenger door still open as the driver shuts theirs: no ping if it shuts within 25 s, a ping if it stays open', async () => {
    for (const stays of [false, true]) {
        const r = rig(); shutAll(r); r.drive(); r.body({ statusDoorSwitchPSD: 1 }); r.cycle();
        await r.tick(10); assert.strictEqual(r.posts.length, 0);
        if (!stays) r.body({ statusDoorSwitchPSD: 0 });
        await r.tick(30);
        assert.deepStrictEqual(r.posts.map((p) => p.body.open), stays ? [['passenger door']] : []);
    }
});
test('the engine goes off after the door opens; a stale rpm does not hide a parked car', async () => {
    const r = rig(); shutAll(r); r.win('PSDR', 20, 'ZWISCHENSTELLUNG'); r.drive();
    r.car(0, 700); r.door(true); r.lv.condition(2); r.t += 3 * S; r.door(false); await r.tick(1);
    assert.strictEqual(r.posts.length, 1);
});
test('every try of one ping carries the same time, whatever the clock does', async () => {
    const r = rig(); let off = 0; r.lv.o.wall = (t) => t + off;
    shutAll(r); r.win('PSDR', 20, 'ZWISCHENSTELLUNG'); r.drive(); r.answer = 'down'; r.cycle();
    await r.tick(11); off = 7200000; await r.tick(11);
    assert.ok(r.posts.length >= 3); assert.strictEqual(new Set(r.posts.map((p) => p.body.at)).size, 1);
});

(async () => {
    let failed = 0;
    for (const [name, fn] of tests) {
        try { await fn(); console.log('ok   ' + name); } catch (e) { failed++; console.log('FAIL ' + name + '\n     ' + (e && e.stack || e)); }
    }
    console.log(tests.length - failed + '/' + tests.length + ' passed');
    process.exit(failed ? 1 : 0);
})();
