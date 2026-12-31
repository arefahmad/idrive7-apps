'use strict';
/** The map to the HUD in Sport and back, on a control socket that takes one owner at a time, as Maps on cluster's (Dec 30). */
const assert = require('assert'), net = require('net'), fs = require('fs'), os = require('os'), path = require('path');
const { MapHud } = require('../apps/aref_eta/eta/maphud.js');
const SOCK = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'maphud-')), 's'), wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
const st = { ev: 'status', state: 'showing', cluster: 1, hud: 0, hud_width_pct: 0, hud_y: 0 }, got = []; let owner = null, refused = 0, owned = 0;
const server = net.createServer((s) => {
    if (owner) { refused++; s.end('{"ev":"status","state":"error","target":null,"page":null,"reason":"busy"}\n'); return; }
    owner = s; owned++; s.write(JSON.stringify(st) + '\n'); s.on('error', () => {}); s.on('close', () => { if (owner === s) owner = null; });
    let b = ''; s.on('data', (d) => { b += d; const L = b.split('\n'); b = L.pop(); L.forEach((x) => { const m = JSON.parse(x); got.push(m); if (m.on !== undefined) st[m.cmd] = Number(m.on); if (m.hud_width_pct) st.hud_width_pct = Number(m.hud_width_pct); s.write(JSON.stringify(st) + '\n'); }); });
});
(async () => {
    await new Promise((ok) => server.listen(SOCK, ok));
    const cfg = {}, notes = [], sent = [], m = new MapHud({ settings: { get: () => undefined } }, cfg, () => {}, (x) => notes.push(x));
    m.connect = () => net.createConnection(SOCK); m.onSent = (x) => sent.push(x);
    const modes = { SPORT: true, COMFORT: false }, run = async (mode, ms) => { for (let t = 0; t < ms; t += 50) { m.tick(false, mode, modes); await wait(50); } };
    await run('COMFORT', 400); assert.strictEqual(owned, 0, 'Comfort: never connected, the page has it to itself');
    let t0 = Date.now(); m.tick(false, 'SPORT', modes); while (!cfg.mapHudPrev && Date.now() - t0 < 2000) await wait(2);
    assert.ok(Date.now() - t0 < 100, 'Sport: sent at once, ' + (Date.now() - t0) + ' ms'); await run('SPORT', 1500);
    assert.strictEqual(st.hud, 1); assert.strictEqual(st.cluster, 0); assert.strictEqual(owner, null, 'let go after'); assert.strictEqual(owned, 1, 'one connection, not one a tick');
    // back while the map tool's own page is open: once the page lets go
    const page = net.createConnection(SOCK); page.on('error', () => {}); page.resume(); await wait(100);
    await run('COMFORT', 1500); assert.ok(refused >= 1 && refused <= 3, 'asked now and then: ' + refused); assert.ok(cfg.mapHudPrev, 'not forgotten'); assert.strictEqual(sent.filter((x) => !x).length, 0);
    page.destroy(); await run('COMFORT', 1600); assert.strictEqual(st.cluster, 1); assert.strictEqual(st.hud, 0); assert.ok(!cfg.mapHudPrev); assert.deepStrictEqual(sent, [true, false]);
    await run('COMFORT', 600); assert.strictEqual(owner, null);
    // refused for want of memory on the way back: taken off, asked for again, till it is there (Dec 31: it stayed black)
    await run('SPORT', 1500); await run('COMFORT', 600); assert.strictEqual(st.cluster, 1); st.state = 'error'; st.reason = "the service's pixel memory is full";
    const g0 = got.length; await run('COMFORT', 4600); const g = got.slice(g0).filter((x) => x.cmd === 'cluster').map((x) => x.on); assert.deepStrictEqual(g.slice(0, 2), ['0', '1'], 'off, then on again: ' + g);
    st.state = 'showing'; st.reason = ''; await run('COMFORT', 6000); const g1 = got.length; await run('COMFORT', 4000); assert.strictEqual(got.length, g1, 'there: left alone'); assert.strictEqual(st.cluster, 1); assert.ok(!cfg.mapHudPrev);
    // already only on the HUD: nothing sent, and not asked every second
    st.hud = 1; st.cluster = 0; const n = got.length, o = owned; await run('SPORT', 2500); assert.strictEqual(got.length, n); assert.strictEqual(owned, o + 1);
    console.log('eta_maphud: ok'); process.exit(0);
})().catch((e) => { console.error(e.stack); process.exit(1); });
