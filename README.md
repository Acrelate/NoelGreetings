# NoelGreetings · Merry Christmas

**An interactive Christmas greeting experience made to share warmth and joy.**

NoelGreetings turns a simple Christmas wish into a memorable little surprise. It combines cinematic 3D visuals, particle animations, and festive interactions to help you share heartfelt holiday greetings with friends.

## Experience

- A choreographed 3D sequence: a gift box opens, a spiral of light rises, particles form a Christmas tree, and a pink ribbon and heart complete the scene
- Procedurally modeled props, built entirely in code: a rounded gift box with a hollow body, a full cross-wrap of satin ribbon, a plush bow, and two smaller presents under the tree
- A fir tree grown from a branch skeleton, dressed in needle particles, glossy baubles, and a satin garland with chase-lit bulbs that light the needles around them
- A volumetric particle heart with a heartbeat, snowfall, and a mirrored floor
- Interactive camera controls after the cinematic sequence
- Synchronized code typing and a Christmas greeting
- Optional synthesized *Jingle Bells* music
- Skip and replay controls
- Reduced-motion support
- Adaptive particle count for smaller screens and software-rendered GPUs

## Run locally

No build step, package installation, or backend is required. The project uses native JavaScript ES modules and an import map. Three.js r170 and its required addons are vendored locally.

```bash
git clone https://github.com/Acrelate/NoelGreetings.git
cd NoelGreetings
python -m http.server 8000
```

Open http://localhost:8000.

> Do not open `index.html` directly with a `file://` URL. Browsers block the ES module imports in that context; use a local HTTP server.

## Tech stack

- Three.js r170 — 3D rendering (vendored locally; no runtime CDN dependency)
- EffectComposer and UnrealBloomPass — post-processing glow, followed by a custom output pass that applies ACES tone mapping and sRGB encoding with dithering
- Custom GLSL shaders — star-dust and needle particles, satin, bulbs, light beam, snow
- Procedural geometry and textures — rounded boxes, swept ribbon strips, an extruded heart, and a studio environment map; no external models or image assets
- Native HTML, CSS, and JavaScript — no framework or build tooling

The whole scene is a pure function of one master clock, so skip and replay only move time. Every particle system is deterministic: seeds are fixed at load time, the comet tail's birth times and jitter are baked once, and positions are derived from `T` — nothing is spawned with `Math.random()` during playback, so the same `T` always produces the same frame. Tree generation is seeded as well, which keeps the same tree shape at any particle budget: 54,000 particles on desktop GPUs and 15,000 on small screens or software renderers.

The master loop advances by the real frame delta, capped at 250 ms per frame. The cap prevents a huge visual jump after a tab switch or shader compile; normal frame times are below it. Playback never rewinds on its own — only the replay button resets the clock to zero.

Google Fonts are loaded as an optional enhancement. If the network is unavailable, the page falls back to system fonts; the 3D engine and application modules are served locally.

## Debugging

Append query parameters to `index.html` to inspect a specific moment:

- `?t=15.9&pause` — load the scene frozen at 15.9 seconds
- `?debug` — expose the renderer, scene, camera, and a `seek(t)` helper on `window.__noel`

With `?debug`, `window.__noel.sample(t)` evaluates the scene state at time `t` without moving the playhead and returns the lid pose, light intensities, glow levels, bloom strength, and the CPU time of that evaluation. `window.__noel.perf.frames` records `[frameMs, T]` for the last 2,400 frames.

## Tests

End-to-end browser checks run against a real WebGL page through the DevTools protocol, using the locally installed Chrome or Edge. There is no Playwright/Puppeteer dependency and no `npm install` step:

```bash
node tests/run-tests.mjs
```

The suite checks that the scene starts without script errors, that the open/close boundaries (2.4 s, 3.7 s, 10.3 s, 12.5 s) and the full 2.2–13.0 s range are continuous, that the lid never overshoots, that identical `T` values produce identical states, that `?t=2.4&pause` matches live playback, and that skip/replay still work. It also checks the complete greeting against the projected tree and the controls at phone, tablet and desktop sizes, including orientation changes. It writes 12 screenshots and per-phase frame timings to `tests/artifacts/` (gitignored).

Headless Chrome falls back to SwiftShader here, so the absolute frame times are software-renderer numbers, not desktop-GPU numbers. Use them to compare phases or before/after runs; the same report includes the CPU time of `updateScene(t)` so animation-side cost can be separated from rasterization. Set `NOEL_HEADFUL=1` to launch a visible Chrome window with the real GPU; that path uses the full 54,000-particle desktop budget and held 16.7 ms p50 across idle/open/spiral/scatter on the RTX 5070 test machine.

Requirements: Node.js 22+ (global `WebSocket`) and Chrome/Edge. Set `CHROME_PATH` if the browser is not in a standard location. `NOEL_SHOTS_ONLY=1` captures screenshots only, `NOEL_HEADFUL=1` runs headful with hardware GPU, and `NOEL_ROOT` / `NOEL_ARTIFACTS` point the server and output at another checkout — useful for before/after comparisons.

## Project structure

```text
.
├── index.html
├── src/
│   ├── main.js      # renderer, post-processing, star-dust pool, camera choreography, master loop
│   ├── lib.js       # easing, seeded RNG, procedural textures and geometry helpers
│   ├── gift.js      # gift boxes, bows, ribbons, light beam
│   ├── tree.js      # branch skeleton, needle particles, trunk, baubles
│   ├── ribbon.js    # satin garland and chase-lit bulbs
│   ├── heart.js     # particle heart
│   ├── snow.js      # snowfall and background stardust
│   ├── stage.js     # gradient backdrop and floor reflections
│   ├── timeline.js  # phase boundaries and typing schedules
│   ├── ui.js        # code editor and greeting panel
│   ├── music.js     # synthesized background music
│   └── style.css
├── tests/
│   └── run-tests.mjs # CDP browser checks, screenshots, frame timings
├── vendor/
│   ├── three.module.js
│   └── jsm/         # OrbitControls and post-processing addons
├── LICENSE
└── vendor/THREE-LICENSE
```

## Repository history

The repository was previously used for an organization demo. The current project replaces that demo with NoelGreetings; the earlier commits remain available in the Git history.

## License

The project is released under the MIT License. The vendored Three.js engine and addons are also MIT-licensed; see [vendor/THREE-LICENSE](vendor/THREE-LICENSE) for the upstream notice.
