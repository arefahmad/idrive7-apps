# aref-stremio

The service behind the app Stremio (`apps/aref_stremio`, unofficial): your own Stremio account and add-ons on an iDrive 7 head unit. GPL-3.0-or-later.

| Part | Runs as | Does |
|---|---|---|
| `service.js` | root | the app's control socket, the sign-in and the posters on disk; starts the client and the player |
| `client.js` (`stremio.js`, `session.js`, `relay.js`, `art.js`, `netx.js`) | uid 13288 (mgu-uplink's internet) | the account, the add-ons, the library, the film's bytes |
| `tvh-player` | root, then nobody | the film from `relay.js` on 127.0.0.1: the picture on the GPU, the sound into SmartXbar |

- Sign-in: Stremio's own link (a QR code); no password in the car. The sign-in is kept in `/var/opt/aref-stremio/state/account.json` (root, 0600) and deleted by Sign out.
- The app, its status and the log never get the sign-in, an add-on's address or a stream's address (those can hold a debrid key).
- Plays direct http(s) links in MP4, MKV and TS: H.264 and H.265, with AAC, Dolby, DTS, TrueHD, FLAC, Opus or MP3 sound. Torrent-only streams are not played. HLS and AV1 are not either.
- Where a title is goes to the Stremio library every minute, at a pause, a stop and the end, as Stremio's own apps write it.
- Test: `test/stremio_service.test.js` (the service and the real player against a stand-in Stremio).

Built on: `service.js`, `client.js`, `session.js`, `art.js` from clucraft/jellyfin-idrive (Drivefin); `player.js`, `netx.js`, `sockgroup.js`, `check.js` and the units from
M850i-amn/idrive7-apps (amn-iptv), itself from aurelmarius/bmw-apps; all GPL-3.0-or-later. `tvh-player` is built here from `../tvh-player` (`build.sh`; FFmpeg
LGPL-2.1-or-later, `FFMPEG-LICENSE`). `jpeg_decoder.js`: jpeg-js (`LICENSE.jpeg-js`). `webp.wasm`, `lodepng.wasm`: from @cwasm/webp 0.1.5 and @cwasm/lodepng 0.1.9
(MIT, Linus Unneback; libwebp BSD-3-Clause, Copyright (c) 2010 Google Inc.; lodepng zlib licence, Copyright (c) 2005-2018 Lode Vandevenne). `cacert.pem`: Mozilla's list (MPL-2.0).
