# Ember Coast Grand Prix

An original top-down 2D racing game. Race three laps of the Sunset Bay
Circuit — a coastal loop with a long start/finish straight, a tight hairpin,
a fast downhill sweeper and a twisty S-section — against five AI rivals in
distinct cars. Brake early for the hairpin, carry speed through the sweeper,
and mind the curbs: the field stays close for all three laps.

## How to play

Open `game/index.html` in a desktop browser (or run `node serve.ts` and open
http://localhost:8080). No network connection is needed; everything the game
loads is a file under `game/`.

Pick your car colour on the menu, then press Enter or click START RACE.

## Controls

- Up / W — accelerate
- Down / S — brake and reverse
- Left / Right or A / D — steer
- P or Esc — pause
- R — restart the race
- M — mute sound

## The race

- 3 laps, 6 cars. First across the line after lap 3 wins.
- The HUD shows your position, lap, race time, lap times, best lap, speed,
  and a live minimap of the whole circuit.
- Going off the asphalt slows you down; hitting the track edge scrapes speed
  off the car. Drifting through fast corners lays skid marks.
- Engine, skid, countdown and finish sounds are synthesised live with
  WebAudio — no audio files.

## Files

- `game/index.html` — the page, HUD and menus
- `game/style.css` — interface styling
- `game/src/track.js` — the Sunset Bay Circuit (spline, geometry, laps)
- `game/src/cars.js` — car physics and the AI drivers
- `game/src/render.js` — track, cars, skid marks and minimap drawing
- `game/src/game.js` — race state, timing, HUD and the main loop
- `game/src/audio.js` — synthesised engine, skid and jingle sounds
- `game/src/input.js` — keyboard input
- `game/src/shots.js` — deterministic screenshot scenes (`?shot=start|race|finish`)
- `game/src/main.js` — bootstrap
- `main.ts` — the entry program: copies `game/` and `screenshots/` to
  `/output` and writes `/output/dossier.json`
- `serve.ts` — a tiny static server for local play-testing

## License

MIT — see LICENSE.
