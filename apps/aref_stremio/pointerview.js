'use strict';
/**
 * pointerview.js - the pointer on a layer of its own (Aref, Jan 1: "touchpad on stremio is very laggy"): it was part of the page, so each move of the finger drew the
 * whole page again, at most 30 times a second. Here a move is a frame of two circles, sent at once (the surface tells about 50 places a second); while the renderer
 * still has the last one, the newest place waits for its tick.
 *
 *   const pv = createPointerView({ RenderClient, Recorder, appId, log });
 *   pv.ready()                 the renderer has it: else the page draws the pointer itself, as before
 *   pv.set({ x, y, down, hot: { x, y, w, h, r } or null }) | pv.set(null)      screen px (1920 x 720); null: gone
 *   pv.top()                   another of the app's layers was just made: this one is made again, over it (the newest is on top)
 * It claims no touch: fingers on the screen go to the page, as without it.
 */
const W = 1920, H = 720, KEEP_MS = 900;
function createPointerView(o) {
    const log = o.log, gpu = new o.RenderClient(o.appId, log, { native: true }), rec = new o.Recorder(W, H, { textScale: 1 });
    let ok = false, cur = null, due = false, lastAt = 0, topT = null, key = 'null';
    gpu.on('ready', () => { ok = !!gpu.native; if (!ok) return; gpu.place({ x: 0, y: 0, w: W, h: H, scale: 1, ox: 0, oy: 0 }); if (cur) draw(); });
    gpu.on('close', () => { ok = false; });
    gpu.on('closed', () => { /* a touch beside everything of ours hid it: the next move shows it again */ });
    gpu.on('tick', () => { if (due) draw(); });
    function draw() {
        if (!ok) return;
        if (!cur) { due = false; gpu.show(false); return; }
        // (a tick that never comes does not hold it for good)
        if (gpu.waiting && Date.now() - lastAt < 120) { due = true; return; }
        due = false; lastAt = Date.now();
        rec.reset(); rec.clear([0, 0, 0, 0]);
        const h = cur.hot;
        if (h) rec.roundRect(h.x, h.y, h.w, h.h, h.r, '#ffffff21');
        rec.circle(cur.x, cur.y, 17.5, '#00000059'); rec.circle(cur.x, cur.y, cur.down ? 9.5 : 12.3, '#ffffff');
        gpu.frame(rec); gpu.show(true);
    }
    gpu.connect();
    const keep = setInterval(() => { if (cur && ok && Date.now() - lastAt > KEEP_MS) draw(); }, 450); if (keep.unref) keep.unref();
    return {
        ready: () => ok,
        set(p) { const k = JSON.stringify(p); if (k === key) return; key = k; cur = p; draw(); },
        top() { clearTimeout(topT); topT = setTimeout(() => { if (ok) { log.info('pointer: made again, on top'); gpu.reconnect(); } }, 300); },
    };
}
module.exports = { createPointerView };
