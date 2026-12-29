# Touchpad

iDrive 7 · inside [Car Hub](../../README.md#car-hub) only · [all apps and how to install](../../README.md)

Runs inside Car Hub. A test, started by hand and only in P: does CarPlay take touches from BMW's own media interface (`MediaPlayer.sendTouchEvent` on `CarPlayMedia`)? After 15 s it makes two swipes by itself, then for two minutes the touchpad on top of the iDrive knob is a finger on CarPlay's screen. It ends by itself, and at once when the car leaves P. CarPlay itself is not changed. What CarPlay answered and what the touchpad sent go to the log (`touchpad test: ...`).
