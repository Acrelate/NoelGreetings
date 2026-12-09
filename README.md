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

The whole scene is a pure function of one master clock, so skip and replay only move time. Tree generation is seeded, which keeps the same tree shape at any particle budget: 54,000 particles on desktop GPUs and 15,000 on small screens or software renderers.

Google Fonts are loaded as an optional enhancement. If the network is unavailable, the page falls back to system fonts; the 3D engine and application modules are served locally.

## Debugging

Append query parameters to `index.html` to inspect a specific moment:

- `?t=15.9&pause` — load the scene frozen at 15.9 seconds
- `?debug` — expose the renderer, scene, camera, and a `seek(t)` helper on `window.__noel`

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
