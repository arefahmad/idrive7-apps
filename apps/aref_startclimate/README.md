# Start Climate

Choose what remote start warms or cools: cabin temperature, how hot each front seat gets (off, 1, 2, 3), and the steering wheel.

## How it works

BMW's climate unit keeps "last used" settings, and a start (remote start included) brings them back. Start Climate sends your choices as those saved settings and turns "climate on remote engine start" on.

A drive changes the saved settings: if you turn the seat heat off on the way home, that's what the next remote start uses. So the app puts your choices back every time you shift into P (Settings > When > Put these back every time I park). You can also press **Save for remote start**.

## Remote start only

This car has no automatic seat heating, so the app turns the seats and wheel on itself, and only after a remote start. A start you make yourself gets your driving temperature and no heat.

The app reads the car's own state (VehicleCondition, as Ambient does):

- **Remote:** the engine runs while the car says nobody is in it (state 3). The app sets the warm-up temperature then. The car refuses seat and wheel heat while nobody is in it, so those wait.
- **You get in:** the car turns drive-ready (state 8 or 10) within 20 minutes of the remote start. The seats and wheel come on then, if the cabin was below the setting when the remote start began.
- **Yours:** the car was drive-ready before the engine started. No heat.
- **Auto start-stop, or the app coming up mid-drive:** neither.

State 3 alone isn't a remote start: the car also shows it for a few minutes after you park and switch off. It counts only with the engine running. If the car sends no state, the car's own park heater turning on with the engine running counts as a remote start, and leaving P counts as getting in.

The head unit restarts the app on some drives, so the last remote start is kept in `remote.json` in the data folder. Each start's kind and the reason go to `startclimate.log` (`start kind: ...`), and so does whether the car took the warm-up temperature (`temperature (remote start) taken` or `NOT taken`).

## Safety

- Only four requests to the climate unit: temperature, seat heating, steering-wheel heating, and remote-start climate on or off. No engine commands.
- Nothing is sent while moving. The automatic put-back happens only in P.
- Every request and the car's answer go to `startclimate.log` in the app's data folder.

## Not yet confirmed in the car

- Whether the car takes a temperature change during a remote start. The log line `temperature (remote start) taken` or `NOT taken` shows it.
- Whether the app sees the car's state on this car. The log's `subscribed state` and `car state N` lines show it. The car logs from Dec 9 to 11 show the car reports it to Ambient.
