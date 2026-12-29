'use strict';
/** Touchpad: the page and the car's side of the test (touchpad.js). Runs only inside Car Hub. Node 8 only. */
const mgu = require('./kit/mgu');
const Car = require('./kit/car');
const FS = require('./kit/fullscreen');
const { Test } = require('./touchpad');
const W = 1600, H = 520;
const PLAYER = 'de.bmw.infotainment.entertainment.mediaplayer.MediaPlayer', PAD = 'de.bmw.infotainment.ControllerElements';

mgu.run({
    async start(ctx) {
        const { ui, log } = ctx;
        const guard = (name, fn) => function () { try { return fn.apply(this, arguments); } catch (e) { log.error('error in ' + name + ': ' + (e && e.stack || e)); return undefined; } };
        const car = new Car(ctx, ['speed', 'gear'], { demo: false });
        // (the car must say it is parked: no value is no)
        const parked = () => { const d = car.data(); return d.stage === 'P' && !(d.speed >= 1); };
        let player = null, timer = null, sub = false;
        const h0 = process.hrtime(), now = () => { const d = process.hrtime(h0); return d[0] * 1000 + d[1] / 1e6; };       // the head unit's clock can jump
        const test = new Test({
            now: now, parked: parked, note: (l) => log.info('touchpad test: ' + l),
            send: async (x, y, action) => {
                if (!player) player = await ctx.signals.proxy(PLAYER, 'CarPlayMedia');
                return ctx.signals.call(player, 'sendTouchEvent', { x: x, y: y, action: action }, 1500);
            },
            changed: () => { if (!test.running() && timer) { clearInterval(timer); timer = null; } },
        });
        const start = guard('start', () => {
            if (!test.start()) return;
            timer = setInterval(guard('tick', () => test.tick()), 25);
            if (!sub) {     // (from the first test on: its frames are dropped while none runs)
                sub = true;
                ctx.signals.watch(PAD, '1', { ZBETouchFrontSide: guard('pad', (v) => test.frame(v)) }, log).then(
                    (s) => log.info('touchpad test: touchpad ' + (s.available ? 'available' : 'not available') + (s.error ? ' (' + s.error + ')' : '')), (e) => log.warn('touchpad: ' + (e && e.message || e)));
            }
        });
        ctx.onShutdown(guard('shutdown', () => test.stop('the app closes')));
        try {
            const base = require('./kit/themes').theme('m_tricolour');
            if (ctx.setTheme) { const D = Object.assign({}, base, { name: 'CarPlay', bg: '#000000', text: '#ffffff', dim: '#98989f', accent: '#0a84ff', sel: '#0a84ff', marker: '#0a84ff', stripes: ['#0a84ff'] }); ctx.setTheme(() => D); }
        } catch (e) { /* the kit's own */ }
        FS.setup(ctx);
        const B = { font: 'bold', literal: true }, M = { font: 'label', literal: true };
        const NOW = { idle: 'Ready', wait: 'Open CarPlay now', up: 'Swiping up by itself', down: 'Swiping down by itself', live: 'Your turn: swipe on top of the knob', done: 'Done' };
        const LINES = ['1.  Press Start, then open CarPlay and a long song list.', '2.  After 15 seconds, watch: does the list move up, then down, by itself?',
            '3.  Then swipe on top of the knob for a minute or so. Does the list follow?', 'It stops by itself, and at once when you leave P.'];
        ctx.loop('MAIN', 2, guard('main', async () => {
            const cv = ctx.canvas(W, H), A = FS.area(cv), x = A.x + 16, y = A.y + 8, w = A.w - 32, run = test.running();
            cv.fillRect(0, 0, W, H + (cv.extra || 0), '#000000');
            cv.text('Touchpad test', x, y + 40, 36, '#ffffff', B);
            cv.roundRect(x, y + 70, w, 230, 26, '#1c1c1e');
            LINES.forEach((l, i) => cv.text(l, x + 30, y + 118 + i * 48, 26, i === 3 ? '#98989f' : '#ffffff', M));
            cv.roundRect(x, y + 320, 320, 96, 26, run ? '#3a3a3c' : '#0a84ff');
            cv.text(run ? 'Stop' : 'Start', x + 160, y + 380, 34, '#ffffff', Object.assign({ align: 'center' }, B));
            FS.button(cv, 'go', x, y + 320, 320, 96, () => { if (test.running()) test.stop('stopped by hand'); else start(); return null; }, { r: 26, slop: 6 });
            cv.text(test.why || NOW[test.stage] + (run ? '  (' + test.left() + ' s)' : ''), x + 350, y + 362, 28, '#ffffff', B);
            const a = Object.keys(test.f.answers);
            cv.text(test.f.sent ? test.f.sent + ' touches sent, ' + test.swipes + ' swipes seen' + (a.length ? '. CarPlay: ' + a[0].replace(/^\w+ /, '').slice(0, 50) : '') : 'Works only in P', x + 350, y + 400, 22, '#98989f', M);
            await ui.image('MAIN_GFX', cv);
        }));
        log.info('started');
    },
});
