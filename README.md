# Embervale — The Lantern Road

An original open-world adventure that runs offline in a desktop browser.
Explore a hand-built valley — Lantern Village, Willow Bridge over the river,
the Gale Windmill, Mistmere lighthouse, Sunken Ruins and the Firefly Grove —
on foot or horseback. Talk to Elder Maren, gather five ember shards from the
landmarks, relight the Ember Shrine, and bring word back to the village.

## Play

```sh
node serve.ts            # then open http://localhost:8080
```

Or serve `game/` with any static file server and open `game/index.html`.
No build step, no network requests, no dependencies — one canvas, one script.

## Controls

- **WASD / arrow keys / click** — move (click sets a destination)
- **Shift** — sprint
- **M** — mount / dismount your horse
- **E / Enter / click** — talk to villagers, advance dialog
- **Mouse wheel** — zoom

The HUD tracks your quest, the dotted route points to your objective, and the
minimap marks every landmark and remaining shard. A slow day cycle turns the
valley from dawn to dusk; fireflies come out in the grove at nightfall, and
the lighthouse beam sweeps Mistmere.

## Handing in (make.fun)

`main.ts` copies `game/` and `screenshots/` to `/output` (or
`$MAKEFUN_OUTPUT_DIR`) and writes `dossier.json` with the vendored
`vendor/makefun-game.ts`, unchanged from the kit:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Screenshots are real browser renders of the game staged with
`?shot=start|village|play|end` (see `shots.json`).

MIT licensed. All art, names and sounds are original and drawn/synthesised
in code at runtime.
