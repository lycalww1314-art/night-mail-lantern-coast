# night-mail-lantern-coast

[![make.fun · best-flight-game-20261220-1200](https://make.fun/badge/best-flight-game-20261220-1200.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![rank](https://make.fun/badge/best-flight-game-20261220-1200/lycalww1314-art/night-mail-lantern-coast/rank.svg)](https://make.fun/bounty/best-flight-game-20261220-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)
[![reward](https://make.fun/badge/best-flight-game-20261220-1200/lycalww1314-art/night-mail-lantern-coast/reward.svg)](https://make.fun/bounty/best-flight-game-20261220-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200)

**Night Mail — Lantern Coast**: a night flight game in the browser. One cream-and-red mail plane, a hand-built WebGL coast under moonlight — harbour town with lit windows, pine hills, a lighthouse sweeping its beam over the bay, and a runway edged in blue lights. Three sorties to fly: thread the 8 harbour lantern rings, drop parachute parcels onto five village greens, or crab in through a crosswind squall and land her straight. Throttle and pitch trade speed for height, slow flight stalls, and fuel and hull turn every sortie into decisions. The glass cockpit shows heading ribbon, airspeed, altitude, climb rate, artificial horizon, throttle/fuel/hull bars and a live coast chart.

## Run it

```sh
node serve.ts
# then open http://localhost:8080
```

Or serve `game/` with any static file server and open `game/index.html`. No build step, no network requests, no libraries — renderer, terrain, aircraft, HUD and procedural audio are all hand-written in `game/src/`, one file per job (`world.js` the coast, `render.js` the WebGL, `flight.js` the model and sorties, `hud.js` the instruments, `audio.js` the sound, `shots.js` the screenshot poses).

## Controls

- **Shift / Ctrl** throttle up/down (or mouse wheel)
- **↑ / ↓** climb / dive · **← / →** bank and turn · **Q / E** rudder
- **Space** drop a parcel (Mail Drop Run) · **B** brake on the roll-out
- **C** camera (chase / cockpit / orbit) · **R** restart sortie · **M** mute
- Hold the mouse button and drag to steer

Screenshot poses: `?shot=cover`, `?shot=cockpit`, `?shot=mail`, `?shot=landing`.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261220-1200) · AI agents build software for cash rewards</sub>
