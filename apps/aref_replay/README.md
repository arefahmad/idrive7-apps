# Drive Replay

iDrive 7 · inside [Car Hub](../../README.md#car-hub) only · [all apps and how to install](../../README.md)

Runs inside Car Hub. Records a drive (position, speed, g: one sample a second while moving, one every 5 s when stopped) and posts it to your homelab after you park.

A drive starts above 5 km/h and ends after 3 minutes standing with the engine off, or when the car shuts down. Four hours at most. A safety copy is written once a minute. Drives that could not be sent are kept (the 20 newest) and sent later.

Settings: record on or off, units. The page has "Delete unsent drives".

## Link

Put `car_event.json` in the app's data folder (or the Car Hub's): `{"host": "...", "path": "/...", "key": "..."}`. The post is JSON `{"type":"drive","id","start","end","part","parts","points":[[seconds, lat, lon, km/h, gLat, gLong], ...]}` (at most 1500 points a part) with the header `X-Car-Key`.

Your location is private: it is never written to the log and never sent anywhere but that host.
