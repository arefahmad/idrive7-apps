# Roadmap

What is planned, and what each item waits on. New things are
built on a PC first and then confirmed on a car.

## Waiting on a car test

| Item | Waits on |
|---|---|
| **Full map on the cluster** (ETA Bar): BC pressed twice spreads the map to the gauges | A Cluster renderer version that isn't released yet |
| **Touchpad**: swipe on top of the iDrive knob to scroll CarPlay | The test in Car Hub: whether CarPlay takes the touches |
| Dash Art: a GIF in the cluster's bottom bar, and a celebration on a new best 0-60 | The bottom bar's position on the cluster, from a calibration grid |

## Planned

| Item | What it does |
|---|---|
| **Launch coach** (Drive Log) | Records the launch of every 0-60 (rpm at launch, how fast the speed builds) and shows which launch gave the best times |
| **Ghost run** (Drive Log) | Your best 0-60 replayed as a bar next to the run going on, like a racing game's ghost |
| **Phone remote** | A page on your phone, over Tailscale, with Drive Log, Fault Watch and Car Care while the car is awake |
| **Car health score** | One score from Fault Watch, Car Care, and the tyre and battery trends, as a widget |
| **Tyre slow-leak detector** | Each tyre's pressure over days; a warning when one drops faster than the others |
| **Battery health** | The 12 V and 48 V batteries at every start; a warning when the trend drops |
| **Car Link** | Homelab alerts on the car's screen, drive recaps to Discord, reminders from the phone, and a Discord alert the moment Fault Watch logs a new or active fault (the code, the control unit, and the drive at that moment). Needs the homelab running and internet in the car |
| **Home and away** | The car tells the homelab when it leaves home and when it arrives (room lights off and on) |
