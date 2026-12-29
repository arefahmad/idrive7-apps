# Leaving Check

iDrive 7 · inside [Car Hub](../../README.md#car-hub) only · [all apps and how to install](../../README.md)

![A rear window is open, everything else is shut](../../docs/screenshots/aref_leaving/main.png)

After a drive, when you open and shut the driver's door with the engine off, it looks at what is still open (doors, windows, sunroof, hood, trunk). If anything is, it posts the list to your homelab at once and tries again every 10 s for 3 min (your phone's hotspot may already be gone). Once per parking. Read-only: it only listens to the car.

A value the car never sent is shown as "the car doesn't say" and never counts as shut or open.

Settings: on or off, and ignore the sunroof.

## Link

Put `car_event.json` in the app's data folder (or the Car Hub's): `{"host": "...", "path": "/...", "key": "..."}`. The post is JSON `{"type":"leaving","open":["driver rear window"],"at":<ms>}` with the header `X-Car-Key`. Without the file the page says "Not linked" and nothing is sent.
