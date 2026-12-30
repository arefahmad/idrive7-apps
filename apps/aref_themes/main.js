'use strict';
/**
 * Sport Themes: a fork of Cluster Themes (bimmer-lab's app, MIT; see NOTICE and README) that redraws the iDrive 7 instrument
 * cluster (the 1920x720 "panel" target) through cluster-render, and hands over to and from ETA Bar in one soft fade (engine/switch.js).
 *
 * The center screen is the app's own page (engine/page.js, a canvas screen): the themes with their pictures, which drive mode
 * shows which, and the settings. Each choice is saved in the app's data/settings.json by the kit; the engine (engine/hud.js)
 * listens and redraws at once. It keeps running after the page is closed (OAP apps stay up in the background).
 *
 * Differences from the original's main.js (Dec 30): the kit here has no impl.background(), but mguAppStartType "autostart"
 * starts start() with the car, so the engine starts there; the first start takes the original's settings over; and the engine
 * stays off while the original Cluster Themes runs (engine/original.js).
 */
const mgu = require('./kit/mgu');
const HudApp = require('./hud');
const Page = require('./page');
const { Original, importSettings } = require('./original');
const path = require('path');

/** The engine, started once. null when it failed (nothing drawn, but the app stays up: an exit here would count as a crash on the car). */
function startHud(ctx) {
    try {
        const hud = new HudApp(ctx);
        hud.start();
        process.on('exit', () => { try { hud.stop(); } catch (e) { /* exiting anyway */ } });
        return hud;
    } catch (e) {
        ctx.log.error('Cluster failed to start: ' + (e && e.stack || e));
        return null;
    }
}

mgu.run({
    start(ctx) {
        // the original's settings, once (before the engine reads any)
        try { importSettings(ctx.settings, ctx.dataDir, new Original({ root: path.resolve(__dirname, '..', '..', '..') }), ctx.log); }
        catch (e) { ctx.log.warn('first start: settings from the original: ' + (e && e.message || e)); }
        const hud = startHud(ctx);
        if (!hud) return;
        new Page(ctx, hud, {
            title: ctx.spec.title, what: 'cluster',
            look: { name: 'Themes', style: 'hero', tags: { gt3: 'race dash', m: 'M8 style', mview: 'M3 / M5 look', vector: 'music panel', sport: 'Live Cockpit', minimal: 'just the speed', track: 'tyres + temps', drag: '0-60 timer', rally: 'rev arc · G-meter', retro80s: '80s digital', cruise: 'calm · trip', dyno: 'safety tiles', ribbon: 'calm · holidays' } },
            tabs: ['look', 'readouts', 'badge', 'map', 'alerts', 'gmeter', 'settings'],
            settings: ['units', 'tempUnits', 'pressureUnits', 'clock', 'timeZone', 'tankLitres', 'redline', 'shiftBefore', 'coldGuard', 'showBoost', 'nightDim', 'cameraNotch', 'keepStrip', 'smoothSwitch', 'holiday', 'demo'],
            // the drive mode check's candidates this app's app.json listens to (engine/hud.js modeDiagLines)
            modeCheck: ['HMI', 'MDrive', 'Engine', 'Sport2'],
        }).start();
    },
});
