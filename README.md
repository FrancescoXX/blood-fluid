# Blood Fluid

A 3D browser fluid simulation: stir a glossy liquid pool, orbit the camera, and watch a Blood-compiled WebAssembly engine drive the current.

**[Live demo](https://blood-fluid.apps.grok.bot)**

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)
[![Blood](https://img.shields.io/badge/Blood-0.0.26-c41e3a)](https://github.com/anomalyco/blood)
[![WebAssembly](https://img.shields.io/badge/WebAssembly-wasm32-654ff0)](https://webassembly.org/)
[![WebGL2](https://img.shields.io/badge/WebGL2-desktop%20%2B%20mobile-990000)](https://www.khronos.org/webgl/)
[![Live demo](https://img.shields.io/badge/demo-live-ff2a3c)](https://blood-fluid.apps.grok.bot)

![Blood Fluid 3D simulation](docs/demo.gif)

![3D Blood pool](docs/screenshot.png)

## Features

- Real-time GPU fluid: advection, curl, vorticity, viscosity, pressure projection, and dye
- 3D heightfield pool with orbit, zoom, bloom, and sunrays
- Flat 2D mode for the classic full-screen swirl look
- Five presets: Blood, Neon, Cyberpunk, Aurora, and Liquid Chrome
- Attract mode that keeps the pool moving until you touch it
- Desktop and mobile input, including two-finger orbit and pinch zoom
- Adaptive quality that lowers simulation resolution when FPS drops
- Static hosting: the site is HTML, CSS, a thin WebGL2 bridge, and a Blood-built WASM module

## Controls

| Input | Action |
| --- | --- |
| Drag / touch | Stir dye and velocity |
| Space or **Burst** | Multi-splat burst |
| Right-drag, **Orbit**, or two fingers | Orbit the 3D camera |
| Scroll or pinch | Zoom |
| **3D orbit** / **2D flat** | Switch the view |
| Preset chips | Blood, Neon, Cyberpunk, Aurora, Chrome |
| Sliders | Curl, viscosity, dye dissipation, splat size, bloom |
| Bloom, Pause, Clear | Toggle post-processing, freeze the sim, reset the pool |

On a phone the preset bar stays visible and the sliders start collapsed. Use **Show controls** to open them. Keys **1–5** switch presets.

## How it works

The simulation is written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. JavaScript is only the host glue the browser requires.

Blood owns:

- simulation parameters and the Navier-Stokes pass schedule
- pointer, gesture, orbit, pinch, and hit-test math
- attract-mode swirls and color presets
- adaptive quality decisions and the resolution profile
- UI state for presets, sliders, pause, bloom, and the phone control panel

`web/app.js` instantiates `fluid.wasm` with no host imports, forwards DOM events, and executes the command stream with WebGL2: ping-pong framebuffers, optional `EXT_color_buffer_float` targets, bloom, sunrays, and a 3D mesh. Blood builds that mesh and decides when quality should change.

GitHub's language bar cannot count Blood. The split below is the hand-written source, not the generated copies.

| Source | Lines | Bytes |
| --- | ---: | ---: |
| Blood (`*.blood`) | 1,928 | 53,313 |
| JavaScript host (`web/app.js`) | 1,174 | 43,322 |
| of which GLSL shader source inside `web/app.js` | 386 | | |

Before this split, the repo carried 1,186 lines / 31,918 bytes of Blood and two copies of a 1,331-line / 48,366-byte `app.js`.

These pieces stay in JavaScript because Blood `0.0.26` on `wasm32-unknown-unknown` cannot call them:

- WebGL2: context creation, shader compile, framebuffers, draws
- DOM: element lookup, class and text updates, pointer capture
- Browser services: `fetch` for the module, `requestAnimationFrame`, `matchMedia`, `devicePixelRatio`, and the canvas rectangle

GLSL stays in `web/app.js` because it is program text passed to WebGL, not simulation logic.

| Item | Value |
| --- | --- |
| Blood compiler | `0.0.26` (`#9278c48e`) |
| Target | `wasm32-unknown-unknown` cdylib, `--opt z` |
| Module | [`web/fluid.wasm`](web/fluid.wasm) |
| Size | **61088 bytes (59.7 KB)** |
| SHA-256 | `83afa5ff74ca31c5771d37c2a82e0b2ef9df9e61662c2b7765a72f559ecc47af` |

The page badge reads the live `.wasm` byte length, so it stays honest after a rebuild.

## Run locally

The committed site in `public/` is static. Any file server works:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory web
```

Open http://127.0.0.1:4173/

A WebGL2 browser is required. Chrome, Edge, Firefox, and Safari on a recent desktop or phone all work. The page needs to be served over HTTP; opening `index.html` as a `file://` URL cannot fetch the WASM module.

## Build

Rebuilding `public/fluid.wasm` needs Blood `0.0.26`, Clang, and `wasm-ld`. The build script refuses any other Blood version so the committed module stays reproducible.

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
sh install.sh
export PATH="$HOME/.blood/bin:$PATH"

# Debian / Ubuntu
sudo apt-get install -y clang lld

blood --version   # blood 0.0.26 ...
./scripts/build.sh
```

The script writes `web/fluid.wasm` and also copies the site into gitignored `public/` and `dist/`. An unmodified tree built with Blood `0.0.26` and `--opt z` reproduces the committed module byte for byte, including the SHA-256 above.

```sh
blood test
```

Production hosting needs no Node runtime. Point any static host at `web/`.

## Project structure

```text
*.blood              Blood engine, input, quality, UI state, camera, presets, tests
package.blood        Blood package manifest
web/                 Page, stylesheet, WebGL2 bridge, and fluid.wasm
scripts/build.sh     Blood 0.0.26 WASM build
docs/                README GIF and screenshots
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the local build, what to rebuild before you commit, and the license note.

## Credits

- [PavelDoGreat/WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) (MIT) is the inspiration. This project follows that GPU fluid pipeline and keeps Pavel Dobryakov's MIT notice in [LICENSE](LICENSE).
- [Blood](https://github.com/anomalyco/blood) is the language and compiler used for the simulation engine.

## License

MIT. Copyright (c) 2026 Francesco Ciulla. See [LICENSE](LICENSE).
