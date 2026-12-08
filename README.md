# noel.js · Merry Christmas

**A cinematic particle Christmas tree, written as code.**

A browser-based holiday short film built with Three.js. On a dark stage, a glowing gift box opens, a spirit of light spirals upward, bursts into stardust, and gathers into a sparkling Christmas tree wrapped in a pink ribbon and crowned with a heart. The source code types itself on the left while a Christmas blessing appears on the right and snow begins to fall.

## Experience

- A choreographed 3D sequence: gift opening, light spiral, particle burst, tree formation, ribbon, and heart
- Interactive camera controls after the cinematic sequence
- Synchronized code typing and Christmas greeting
- Snowfall and optional synthesized Jingle Bells music
- Skip and replay controls
- Reduced-motion support
- Adaptive particle count for smaller screens and software-rendered GPUs

## Run locally

No build step, package installation, or backend is required. The project uses native JavaScript ES modules and an import map. Three.js r170 and its required addons are vendored locally.

```bash
git clone https://github.com/Acrelate/demo-repository.git
cd demo-repository
python -m http.server 8000
```

Open http://localhost:8000.

> Do not open `index.html` directly with a `file://` URL. Browsers block the ES module imports in that context; use a local HTTP server.

## Tech stack

- Three.js r170 — 3D rendering (vendored locally; no runtime CDN dependency)
- EffectComposer and UnrealBloomPass — post-processing glow
- Custom GLSL point shaders — particle effects, sparkle, and comet tail
- Native HTML, CSS, and JavaScript — no framework or build tooling

Google Fonts are loaded as an optional enhancement. If the network is unavailable, the page falls back to system fonts; the 3D engine and application modules are served locally.

## Project structure

```text
.
├── index.html
├── src/
│   ├── main.js      # scene, particles, camera choreography, master loop
│   ├── timeline.js  # phase boundaries and typing schedules
│   ├── ui.js        # code editor and blessing panel
│   ├── music.js     # synthesized background music
│   └── style.css
├── vendor/
│   ├── three.module.js
│   └── jsm/         # OrbitControls and post-processing addons
├── LICENSE
└── vendor/THREE-LICENSE
```

## Project history

This repository previously contained a lightweight organization demo. Its original commits remain in the Git history; this branch replaces the demo's current website with the Noel Cinematic experience.

## License

The project is released under the MIT License. The vendored Three.js engine and addons are also MIT-licensed; see [vendor/THREE-LICENSE](vendor/THREE-LICENSE) for the upstream notice.
