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
- A gift link that carries the greeting: append `?to=收礼人&m=一句祝福&from=署名&letter=一封信正文&tone=warm|poetic|cheerful` to the URL and the whole show is addressed to that person — the greeting card reads `TO:名字`, the typed blessing is your own sentence (wrapped to at most five lines), a signature line `—— 来自 ××` fades in after it, the typed code line becomes `greet("Merry Christmas, 名字")`, and the letter envelope holds your full message (or a default letter per tone, ported from the reference project's copy). The **信** button (appears with the replay button) opens the envelope: flap lifts, paper slides out, the letter types itself out character by character with a chime, and can be re-read; the **分享** button (appears at camera unlock) hands the URL over via the system share sheet, falling back to a copied link with a toast. Everything lives in the link you send
- A snow-town hugging the tree: five particle cottages with bright snow-cleared rooflines and warm blinking windows, three mini pines and an S-shaped golden path, plus chimney smoke rising in a loop. **Click a cottage** and the whole house lights up with a blinking flash and a pentatonic wind-chime note. The geometry is ported from the reference project's town; it is rebuilt here on a fixed seed, revealed segment by segment (rooflines → walls → windows → doors → path) as the tree finishes forming, and stays lit for the finale
- A deep-blue winter night instead of a black void: the backdrop is a ported screen-space shader — smooth aurora curtains with vertical magnetic-line pillars, a soft pearl moon halo, distant mountain silhouettes, an ice-lake sheen and its own twinkling star field — tinted by the theme's sky/aurora colours, drifting with time and parallaxing gently with the orbit camera. Two large low-opacity glow sprites over the tree core give the needles a volumetric night-mist feel
- Time and festival awareness: a small date chip in the top-right corner shows the date, weekday, lunar date (干支年 农历月日) and today's festival in Beijing time, refreshing at midnight. The lunar calendar, the twenty-four solar terms and a full solar/lunar festival table are ported from the reference project (whose lunar data itself comes from the MIT-licensed jjonline/calendar.js). When the URL names no colour (`?theme=` / `?hue=`), the opening screen pre-selects and announces a recommended theme: pine for the Christmas season, gold for New Year, crimson for Spring Festival, otherwise the default rose
- A 12-second vertical share clip: the **短片** button (appears at camera unlock) opens a 720×1280 compositor — the live HDR canvas is cover-cropped into portrait, framed with a golden border and captions (date, a handwritten *Merry Christmas*, 致 收礼人, your blessing line, the theme label and the year), and recorded with a slow orbiting camera via `captureStream` + `MediaRecorder` (MP4 first, webm fallback), mixing in the music through a `MediaStreamAudioDestinationNode`; the recording can be re-taken and downloaded. The recorder and the caption layout are ported from the reference project
- A two-tune music box: ♪ **铃儿响叮当** (this project's original arrangement) and ♪ **平安夜** (score ported from the reference project, C-major notation transposed +2 to D as they do); the tune button cycles, and switching while playing restarts the loop with the new score
- Runtime quality degradation: if the frame-time EMA stays above 24 ms for more than 4 s on a hardware GPU, the internal pixel ratio steps down by 0.25 (floor 1) — the same idea as the reference project's auto-DPR; `?debug` exposes the current value as `window.__noel.dpr`
- Interactions after the camera unlock: **click the tree** and a ring of golden sparkle answers at the clicked spot with a chime; **星散 / 聚树** (the scatter button, or Space) dissolves the whole tree into a swirling galaxy of stardust — ribbons, baubles and the heart topper fold away, two fireworks salute the moment — and gathers it back; meteors occasionally streak across the deep-blue sky
- Theme-matched night skies: each colour preset carries its own hand-tuned sky tint and aurora trio (rose ≈ the emerald aurora night, violet ≈ rose-moon, ice ≈ snowland gold, pine ≈ nordic ember, gold ≈ champagne noir, crimson ≈ a warm red nebula), so the background always harmonises with the tree colour; a custom `?hue=` derives its sky by the same hue rotation
- Chrysanthemum-bead fireworks: sphere bursts are laid out as golden-angle radial strings — six beads per string pull dashed light trails out to a bright white crown bead, with a slow inner fill, across eight rotating colour slots (themed heart & peony plus ice-blue, mint, amber, lilac) — with a launch whistle and a low boom (the bead-string burst structure is ported from the reference project)
- A collapsible control bar: the bottom-right buttons fold away into one ✦ button so the scene stays clean; click it (during the show only 跳过 stays out) to unfold 音乐 / 曲目 / 颜色 / 信 / 分享 / 短片 / 星散 / 重播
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
- `?to=名字` / `?m=祝福` / `?from=署名` / `?letter=正文` / `?tone=warm|poetic|cheerful` — personalize the greeting (caps: 8 / 40 / 8 / 120 chars); combine with `start=1` to open straight into the personalized show. `?letter=1` (or omitting `letter`) uses a default letter for the chosen tone

With `?debug`, `window.__noel.sample(t)` evaluates the scene state at time `t` without moving the playhead and returns the lid pose, light intensities, glow levels, bloom strength, and the CPU time of that evaluation. `window.__noel.perf.frames` records `[frameMs, T]` for the last 2,400 frames. `window.__noel.post` exposes the post pipeline (`fx` holds the flash, zoom, rays, and light position; `opt.dream` and `opt.fx` toggle the passes), and `entrance` / `vortex` / `fireworks` / `ambience` expose their particle systems. `window.__noel.locked` reports whether the camera choreography is still in control.

## Tests

End-to-end browser checks run against a real WebGL page through the DevTools protocol, using the locally installed Chrome or Edge. There is no Playwright/Puppeteer dependency and no `npm install` step:

```bash
node tests/run-tests.mjs
```

The suite checks that the scene starts without script errors, that the camera choreography has not been unlocked during start-up, that the HDR frame buffer contains no NaN or Inf pixels at 144 moments along the timeline (a single unguarded `pow` in a shader is enough to black out an MSAA frame), that the open/close boundaries (2.4 s, 3.7 s, 10.3 s, 12.5 s) and the full 2.2–13.0 s range are continuous, that the lid never overshoots, that identical `T` values produce identical states, that `?t=2.4&pause` matches live playback, and that skip/replay still work. It also checks the complete greeting against the projected tree and the controls at phone, tablet and desktop sizes, including orientation changes, and the colour themes: the default palette is used untransformed, `?theme=violet` and a custom `?hue=` recolour both the scene and the UI with no NaN/Inf anywhere, and the picker opens, applies a preset and a custom hue through the URL, and fits on a phone screen. The opening screen is covered too: with no parameters it appears and parks the timeline, pre-selecting the day's recommended theme (date-aware, so the test computes the expectation through the same calendar module), selecting a colour never navigates on its own, an unchanged colour starts without a reload and starts the music, a changed colour opens with `start=1` and plays immediately, re-theming after the show started never returns to the opening screen, and reduced-motion and the debug parameters skip it. Click-to-burst fireworks are exercised as well: no burst while the choreography owns the camera or while dragging, and a click after the unlock spawns a shell in the clicked half of the sky together with the one-time hint. The gift-link group opens the page with `?to&m&from&letter` and asserts the personalized TO line, blessing text, signature, code line, the envelope flow (open → paper → typed letter → re-read → close) with a link carrying real UTF-8 values, the share toast, the default copy without parameters, and the blessing wrapper's truncation rules; the calendar group pins lunar conversions and festival lookups to known dates (2026-02-17 = 丙午年正月初一, Christmas/New Year theme advice), checks the date chip, the letter's lunar header and the town's reveal window; the clip group exercises the tune cycling (with out-of-range clamping), the `__noel.dpr` probe and the recorder's open → start → early-close path. It writes 31 screenshots (17 desktop key frames from the entrance to the fireworks and the greeting, 2 phone, 1 tablet, 2 violet key frames, the colour picker on desktop and phone, the opening colour screen on desktop and phone, a clicked firework, the letter envelope and opened letter, the town in the finale, and the clip modal) and per-phase frame timings to `tests/artifacts/` (gitignored).

Headless Chrome falls back to SwiftShader here, so the absolute frame times are software-renderer numbers, not desktop-GPU numbers. Use them to compare phases or before/after runs; the same report includes the CPU time of `updateScene(t)` so animation-side cost can be separated from rasterization. Set `NOEL_HEADFUL=1` to launch a visible Chrome window with the real GPU; that path uses the full 54,000-particle desktop budget and held 16.7 ms p50 across idle/open/spiral/scatter on the RTX 5070 test machine.

Requirements: Node.js 22+ (global `WebSocket`) and Chrome/Edge. Set `CHROME_PATH` if the browser is not in a standard location. `NOEL_SHOTS_ONLY=1` captures screenshots only, `NOEL_HEADFUL=1` runs headful with hardware GPU, and `NOEL_ROOT` / `NOEL_ARTIFACTS` point the server and output at another checkout — useful for before/after comparisons.

## Project structure

```text
.
├── index.html
├── src/
│   ├── main.js      # renderer, star-dust pool, camera choreography, key-moment effects, master loop
│   ├── post.js      # HDR post pipeline: MSAA target, two bloom layers, god rays, warm grade, runtime DPR
│   ├── entrance.js  # star-streak convergence, gift dissolve, ring of light, floor ripple
│   ├── vortex.js    # floor galaxy, star-trail spiral, spark fountain, firework bloom after the gift opens
│   ├── fireworks.js # heart / willow / peony / ring shells placed in the empty sky of the layout, plus click-to-burst shells
│   ├── ambience.js  # candle ring and warm pool under the tree, floating light motes
│   ├── town.js      # distant snow-town: cottages, mini pines, golden path, chimney smoke (ported, re-seeded)
│   ├── lib.js       # easing, seeded RNG, procedural textures and geometry helpers
│   ├── gift.js      # gift boxes, bows, ribbons, light beam
│   ├── tree.js      # branch skeleton, needle particles, growth front, trunk, baubles
│   ├── ribbon.js    # satin garland and chase-lit bulbs
│   ├── heart.js     # particle heart
│   ├── snow.js      # snowfall and background stardust
│   ├── stage.js     # gradient backdrop and floor reflections
│   ├── timeline.js  # phase boundaries and typing schedules (blessing lines from ?m)
│   ├── theme.js     # role-based colour palette, OKLCH hue derivation, ?theme= / ?hue=
│   ├── personal.js  # ?to / ?m / ?from / ?letter / ?tone parsing, blessing line wrapping (ported)
│   ├── letter.js    # the envelope → paper → typed letter overlay (ported)
│   ├── calendar.js  # Beijing-time lunar calendar, solar terms, festival tables, theme advice (ported)
│   ├── clip.js      # 720×1280 vertical share-clip recorder and caption compositor (ported)
│   ├── ui.js        # code editor, greeting panel, date chip, colour picker and opening screen
│   ├── music.js     # synthesized music box (two tunes) and small chimes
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

Several features are ported from [yyds8170-ctrl/webgl-christmas-tree](https://github.com/yyds8170-ctrl/webgl-christmas-tree) (the URL personalization parameters and default letter copy, the letter-envelope overlay, the lunar/festival engine, the snow-town geometry, the share-clip recorder and the Silent Night score). That upstream project is licensed under **PolyForm Noncommercial 1.0.0**, so the ported files carry its terms: they are free to use and redistribute for non-commercial purposes only. The full notice and the ported-file list live in [LICENSE-PORTED.md](LICENSE-PORTED.md); everything else in this repository remains MIT.
