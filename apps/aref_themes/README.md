# Sport Themes

<img src="icon.png" width="72" align="left" alt="Sport Themes icon">

> **Sport Themes is a fork of Cluster Themes, and the themes are not mine.** The themes, the center-screen page, the drawing engine and the fonts are the work of **[bimmer-lab](https://github.com/bimmer-lab/apps)** (who wrote Cluster Themes) and **[alexpereap](https://github.com/alexpereap/pereaperformance-idrive7-apps)** (whose copy of Cluster Themes 0.19.9, with a third readout under the gear in GT3, this is taken from). MIT: the licences are in [LICENSE](LICENSE), the projects it builds on in [NOTICE](NOTICE).
>
> iDrive 7 only. Install the *Cluster renderer* tool (cluster-render 0.5.1 or newer) first.

It redraws the instrument cluster with a full theme (GT3, M, M view, Vector, Sport, Minimal, Track, Drag, Rally, Retro 80s, Cruise, Dyno, Ribbon) in the drive modes you pick, with shift lights, boost, temperatures, tyres, a G-meter and a 0-60 timer. All the themes and all the settings are the original's. What this fork adds is the **switch**.

## What it changes

**One motion between Comfort and Sport** (with [ETA Bar](../aref_eta/README.md); without ETA Bar the theme still fades by itself).

- **Into Sport:** the theme makes every one of its layers hidden (opacity 0) and waits until each is written to the cluster. Then the cluster itself fades them in together, 350 ms, one `animate` per layer, nothing sent per frame. ETA Bar's layers stay up under the theme until the fade is over.
- **Back to Comfort:** the theme stays up while ETA Bar puts its layers and the map back behind it. When ETA Bar says it is ready (or after 1.4 s), the cluster fades the whole theme out in one motion, and only then is the theme dropped.
- **A quick flick** either way turns the fade round from where it is, with no jump. An unknown drive mode (`SIGNAL_UNBEFUELLT`, `INITIALISIERUNG` at start and switch-off) changes nothing.
- The two apps talk through two small files on `/dev/shm/aref-themes/` (`theme.json`, `eta.json`, each rewritten every second). Where either is missing or silent, the other does what it did before.
- The theme is drawn above ETA Bar's layers (content z 100 and up), so ETA Bar need not hide before the fade.
- Setting **Fade to and from ETA Bar** (on by default). Off: the layers are seen as soon as they are made, as in the original.

**Beside the original.** This app has its own id, so it installs next to Cluster Themes while you test. Only one of the two ever draws: if the original is running (its process, or its layers on the panel), this app stays off and says so on its page, then takes over a few seconds after the original is closed (App Manager) or removed. At its first start it takes the original's saved settings (and its readout slots and 0-60 runs) over, when it can read them.

**Starts with the car** always (the kit here starts an autostart app's `start()`; the original's "Start with the car" setting is not kept).

## Why: what the logs of real switches showed (Dec 30)

Comfort to Sport: ETA Bar hid its layers 0.1-0.65 s after the car's signal (1.8-2 s on two busy ones), a dark fade came and went before the theme was complete, and the theme took 0.4-1.1 s to build and 1.3 s (first time) to open its four connections, its layers appearing one after another. Sport to Comfort: the theme's layers went in 3-70 ms, BMW's own layout showed alone for 50-245 ms, then ETA Bar's music widget came in pieces, the map 0.31-0.55 s after the signal and the strip 0.5-1.3 s. Details are in the commit message.

## Files

| | |
|---|---|
| `main.js` | starts the engine, takes the original's settings over, opens the page |
| `engine/hud.js`, `layouts.js`, `shaders.js`, `page.js` ... | the original's drawing engine and page (bimmer-lab's `shared/`) |
| `engine/switch.js` | the switch: states, the fade, ETA Bar's answer |
| `engine/original.js` | finding the original, taking its settings over |
| `engine/tc_*.js` | the original's versions of the kit modules it was written against (car data, engine-unit link, HUD claim, gauges, demo drive) |
| `data/hud/` | fonts, theme layouts and pictures (packed into `hud.pack`) |

`engine/handover_link.js` is shared with ETA Bar (`aref_eta/eta/handover_link.js`, app.json `share`). Tests: `test/themes_handover.test.js`, `test/themes_original.test.js`.
