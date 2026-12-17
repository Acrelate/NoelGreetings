# NoelGreetings · Merry Christmas

**An interactive Christmas greeting experience made to share warmth and joy.**

NoelGreetings turns a simple Christmas wish into a memorable little surprise. It combines cinematic 3D visuals, particle animations, and festive interactions to help you share heartfelt holiday greetings with friends.

## Experience

- A choreographed 3D sequence: star streaks converge into the gift box, the lid opens, a spiral of light rises and blooms like a firework, the falling sparks gather into a spinning star disc that grows the Christmas tree from the ground up, and a pink ribbon and heart complete the scene
- A particle entrance: thousands of star streaks fly in from a shell around the stage and land on the gift's surface, the box materializes through a noise dissolve with a glowing edge, and the landing sends out a soft ring of light and a ripple across the floor
- A starlight vortex after the gift opens: a floor galaxy with logarithmic spiral arms, a six-strand spiral of star trails rising around the tree axis, and a fountain of sparks from the open box; in the last stretch of the climb the comet head settles into the centre of the spiral's top ring, then opens into a golden chrysanthemum whose sparks drop like rain
- Tree formation with a visible growth front: a glowing ring rises from the trunk to the tip, the branch skeleton shows through as light wires, and star-shaped glitter, gold flecks, and frost points settle into the needles
- Fireworks in the night sky: a heart-shaped shell opens in the sky beside the tree-topper heart as the greeting appears, then golden willows, rose peonies, and warm white rings keep blooming along both sides of the sky — each shell is placed in an empty spot of the current layout, never over the tree crown, the code panel, or the greeting. The burst flash starts wide and round: a small, ultra-bright flash would collapse into a blocky square in the quarter-resolution bloom buffer, so the flash is sized for it and the sparks lift off from a small disc instead of a single point
- Click-to-burst fireworks: once the camera is handed over after the show, clicking anywhere in the sky launches a shell that rises and bursts right there (dragging still orbits; a one-time hint appears at the handover)
- A romantic finale: snow starts drifting while the ribbon is still being traced, a ring of candlelight flickers around the base of the tree, and soft light motes float upward
- Warm, film-like post-processing: two bloom layers, gentle god rays, a touch of zoom blur on the key moments, ACES tone mapping with a rose-and-gold split-tone, and 4× MSAA on desktop GPUs
- Procedurally modeled props, built entirely in code: a rounded gift box with a hollow body, a full cross-wrap of satin ribbon, a plush bow, and two smaller presents under the tree
- A fir tree grown from a branch skeleton, dressed in needle particles, glossy baubles, and a satin garland with chase-lit bulbs that light the needles around them
- A volumetric particle heart with a heartbeat, snowfall, and a mirrored floor
- Interactive camera controls after the cinematic sequence
- A colour theme for the whole greeting, chosen before the show starts: the opening screen asks 选一种颜色，开启祝福 with six presets (rose pink, violet, ice blue, pine green, gold, crimson) and a custom hue slider. Picking a colour only previews it on the card; 开启祝福 then starts the show — without a reload when the colour is unchanged (that first click also unlocks the music), or by opening the new colour's URL with `start=1` when it changed. Everything recolours — backdrop, lights, ribbons, needles, the heart, fireworks, and the UI — while the warm accents (gold flecks, champagne highlights, candlelight) stay, so violet reads as violet-and-gold rather than a flat tint. The colour lives in the link you share, and the **颜色** button in the bottom-right corner re-themes and restarts the show at any time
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
- A custom HDR post pipeline (`src/post.js`) — the scene renders into a half-float target (4× MSAA on desktop GPUs), passes through two bloom layers (a tight glow and a wide, dream-like haze), then soft god rays, a touch of zoom blur, and a final composite with ACES tone mapping, saturation, rose-and-gold split-toning, vignette, film grain, and dithering
- A role-based colour palette (`src/theme.js`) — every themed colour in the scene (backdrop, key/rim/hemisphere lights, gift palettes, needle and heart ramps, garland, fireworks, snow, textures, UI) is listed once, exactly as it was originally authored. Other themes are derived by rotating the hue in OKLCH, keeping lightness and scaling chroma by how wide the gamut is at that hue (violet and blue can go more vivid than rose; yellow and green need less), with a bisection fallback that pulls chroma back into sRGB. The default theme applies no transform at all, so rose pink is bit-identical to the pre-theme code
- Custom GLSL shaders — star-dust and needle particles, entrance streaks, the vortex, fireworks, candlelight, the gift's dissolve, satin, bulbs, light beam, snow
- Procedural geometry and textures — rounded boxes, swept ribbon strips, an extruded heart, and a studio environment map; no external models or image assets
- Native HTML, CSS, and JavaScript — no framework or build tooling

The whole scene is a pure function of one master clock, so skip and replay only move time. Every particle system is deterministic: seeds are fixed at load time, the comet tail's birth times and jitter are baked once, and positions are derived from `T` — nothing is spawned with `Math.random()` during playback, so the same `T` always produces the same frame. Tree generation is seeded as well, which keeps the same tree shape at any particle budget: 54,000 particles on desktop GPUs and 15,000 on small screens or software renderers. The entrance (2,600 star streaks) and the vortex (about 7,300 particles) follow the same rule and run at 35% of those counts on the low tier. So do the fireworks: every spark's position is a closed-form function of its age (radial flight with air drag plus gravity), and each shell's burst point is resolved once from the layout and the choreographed camera pose at its burst time.

The quality tier is picked at load time: software renderers and screens whose shorter side is under 700 px get the low tier (fewer particles, no floor reflection, no MSAA, no wide bloom and streak/god-ray passes, a 0.5 pixel ratio on software renderers); everything else gets the full tier at up to 1.75× device pixel ratio.

The master loop advances by the real frame delta, capped at 250 ms per frame. The cap prevents a huge visual jump after a tab switch or shader compile; normal frame times are below it. Playback never rewinds on its own — only the replay button resets the clock to zero.

Google Fonts are loaded as an optional enhancement. If the network is unavailable, the page falls back to system fonts; the 3D engine and application modules are served locally.

## Debugging

Append query parameters to `index.html` to inspect a specific moment:

- `?t=15.9&pause` — load the scene frozen at 15.9 seconds
- `?debug` — expose the renderer, scene, camera, post pipeline, and a `seek(t)` helper on `window.__noel`
- `?hq` / `?lq` — force the desktop or the low quality tier; `?hq` also renders at a 1× pixel ratio, so the full-quality frame can be captured on a software renderer
- `?nomsaa` — turn off MSAA on the desktop tier
- `?theme=violet` — a colour preset (`rose` is the default; the others are `violet`, `ice`, `pine`, `gold`, `crimson`)
- `?hue=310` — a custom main hue in OKLCH degrees (0–360), which is what the picker's slider sets. `?theme=` wins if both are given
- `?start=1` — skip the opening colour screen and play immediately (this is what the start button writes). The opening screen is also skipped by `?t=`, `?pause`, `?debug`, and by `prefers-reduced-motion`, so debugging and screenshots behave exactly as before

With `?debug`, `window.__noel.sample(t)` evaluates the scene state at time `t` without moving the playhead and returns the lid pose, light intensities, glow levels, bloom strength, and the CPU time of that evaluation. `window.__noel.perf.frames` records `[frameMs, T]` for the last 2,400 frames. `window.__noel.post` exposes the post pipeline (`fx` holds the flash, zoom, rays, and light position; `opt.dream` and `opt.fx` toggle the passes), and `entrance` / `vortex` / `fireworks` / `ambience` expose their particle systems. `window.__noel.locked` reports whether the camera choreography is still in control.

## Tests

End-to-end browser checks run against a real WebGL page through the DevTools protocol, using the locally installed Chrome or Edge. There is no Playwright/Puppeteer dependency and no `npm install` step:

```bash
node tests/run-tests.mjs
```

The suite checks that the scene starts without script errors, that the camera choreography has not been unlocked during start-up, that the HDR frame buffer contains no NaN or Inf pixels at 144 moments along the timeline (a single unguarded `pow` in a shader is enough to black out an MSAA frame), that the open/close boundaries (2.4 s, 3.7 s, 10.3 s, 12.5 s) and the full 2.2–13.0 s range are continuous, that the lid never overshoots, that identical `T` values produce identical states, that `?t=2.4&pause` matches live playback, and that skip/replay still work. It also checks the complete greeting against the projected tree and the controls at phone, tablet and desktop sizes, including orientation changes, and the colour themes: the default palette is used untransformed, `?theme=violet` and a custom `?hue=` recolour both the scene and the UI with no NaN/Inf anywhere, and the picker opens, applies a preset and a custom hue through the URL, and fits on a phone screen. The opening screen is covered too: with no parameters it appears and parks the timeline, selecting a colour never navigates on its own, an unchanged colour starts without a reload and starts the music, a changed colour opens with `start=1` and plays immediately, re-theming after the show started never returns to the opening screen, and reduced-motion and the debug parameters skip it. Click-to-burst fireworks are exercised as well: no burst while the choreography owns the camera or while dragging, and a click after the unlock spawns a shell in the clicked half of the sky together with the one-time hint. It writes 27 screenshots (17 desktop key frames from the entrance to the fireworks and the greeting, 2 phone, 1 tablet, 2 violet key frames, the colour picker on desktop and phone, the opening colour screen on desktop and phone, and a clicked firework) and per-phase frame timings to `tests/artifacts/` (gitignored).

Headless Chrome falls back to SwiftShader here, so the absolute frame times are software-renderer numbers, not desktop-GPU numbers. Use them to compare phases or before/after runs; the same report includes the CPU time of `updateScene(t)` so animation-side cost can be separated from rasterization. Set `NOEL_HEADFUL=1` to launch a visible Chrome window with the real GPU; that path uses the full 54,000-particle desktop budget and held 16.7 ms p50 across idle/open/spiral/scatter on the RTX 5070 test machine.

Requirements: Node.js 22+ (global `WebSocket`) and Chrome/Edge. Set `CHROME_PATH` if the browser is not in a standard location. `NOEL_SHOTS_ONLY=1` captures screenshots only, `NOEL_HEADFUL=1` runs headful with hardware GPU, and `NOEL_ROOT` / `NOEL_ARTIFACTS` point the server and output at another checkout — useful for before/after comparisons.

## Project structure

```text
.
├── index.html
├── src/
│   ├── main.js      # renderer, star-dust pool, camera choreography, key-moment effects, master loop
│   ├── post.js      # HDR post pipeline: MSAA target, two bloom layers, god rays, warm grade
│   ├── entrance.js  # star-streak convergence, gift dissolve, ring of light, floor ripple
│   ├── vortex.js    # floor galaxy, star-trail spiral, spark fountain, firework bloom after the gift opens
│   ├── fireworks.js # heart / willow / peony / ring shells placed in the empty sky of the layout, plus click-to-burst shells
│   ├── ambience.js  # candle ring and warm pool under the tree, floating light motes
│   ├── lib.js       # easing, seeded RNG, procedural textures and geometry helpers
│   ├── gift.js      # gift boxes, bows, ribbons, light beam
│   ├── tree.js      # branch skeleton, needle particles, growth front, trunk, baubles
│   ├── ribbon.js    # satin garland and chase-lit bulbs
│   ├── heart.js     # particle heart
│   ├── snow.js      # snowfall and background stardust
│   ├── stage.js     # gradient backdrop and floor reflections
│   ├── timeline.js  # phase boundaries and typing schedules
│   ├── theme.js     # role-based colour palette, OKLCH hue derivation, ?theme= / ?hue=
│   ├── ui.js        # code editor, greeting panel, colour picker and opening screen
│   ├── music.js     # synthesized background music
│   └── style.css
├── tests/
│   └── run-tests.mjs # CDP browser checks, screenshots, frame timings
├── vendor/
│   ├── three.module.js
│   └── jsm/         # OrbitControls, UnrealBloomPass and its dependencies
├── LICENSE
└── vendor/THREE-LICENSE
```

## Repository history

The repository was previously used for an organization demo. The current project replaces that demo with NoelGreetings; the earlier commits remain available in the Git history.

## 致谢与社区

- [LINUX DO](https://linux.do/) — 新的理想型社区。

## License

The project is released under the MIT License. The vendored Three.js engine and addons are also MIT-licensed; see [vendor/THREE-LICENSE](vendor/THREE-LICENSE) for the upstream notice.
