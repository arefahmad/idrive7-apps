# Start Climate

Choose what remote start warms or cools: cabin temperature, how hot each front seat gets (off, 1, 2, 3), and the steering wheel.

## How it works

BMW's climate unit keeps "last used" settings, and a start (remote start included) brings them back. Start Climate sends your choices as those saved settings and turns "climate on remote engine start" on.

A drive changes the saved settings: if you turn the seat heat off on the way home, that's what the next remote start uses. So the app puts your choices back every time you shift into P (Settings > When > Put these back every time I park). You can also press **Save for remote start**.

## Remote start only

This car has no automatic seat heating, so the app turns the seats and wheel on itself, and only on a remote start. A start you make yourself gets your driving temperature and no heat.

The car sends no "remote start" flag the app knows, so the app tells them apart by the front doors:

- **Remote:** the engine starts in P with no front door opened in the 2 minutes before. If the head unit wakes with the engine already running, it's a remote start when the car then stays in P with the doors shut for 45 seconds.
- **Yours:** a front door opened just before the start, or you shift out of P first.
- **Auto start-stop:** the engine coming back after a short stop is neither.

Each start's kind and the reason go to `startclimate.log` (`start kind: ...`).

## Safety

- Only four requests to the climate unit: temperature, seat heating, steering-wheel heating, and remote-start climate on or off. No engine commands.
- Nothing is sent while moving. The automatic put-back happens only in P.
- Every request and the car's answer go to `startclimate.log` in the app's data folder.

## Not yet confirmed in the car

Whether the head unit, and so this app, is running during a remote start. If it stays asleep until you open the door, the app can't heat anything until then; the log's `start seen ... app up N s` and `start kind` lines show it.
