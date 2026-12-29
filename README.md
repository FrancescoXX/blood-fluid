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
- Static hosting: the built site is HTML, CSS, JS, and a ~44 KB WASM module

## Controls

| Input | Action |
| --- | --- |
| Drag / touch | Stir dye and velocity |
| Space | Multi-splat burst |
| Right-drag or two fingers | Orbit the 3D camera |
| Scroll or pinch | Zoom |
| **3D orbit** / **2D flat** | Switch the view |
| Preset chips | Blood, Neon, Cyberpunk, Aurora, Chrome |
| Sliders | Curl, viscosity, dye dissipation, splat size, bloom |
| Bloom, Pause, Clear | Toggle post-processing, freeze the sim, reset the pool |

On a narrow screen the control panel starts collapsed. Use **Show controls** to open it.

## How it works

The simulation controller is written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. A small WebGL2 host loads that module and draws the result.

Blood owns:

- simulation parameters and the Navier-Stokes pass schedule
- pointer and emitter splats
- attract-mode swirls
- 3D orbit, zoom, and hit-test math
- the color presets

`web/app.js` is the WebGL2 bridge. It instantiates `fluid.wasm` with no host imports, copies a compact command stream out of the module, and runs the GPU passes: ping-pong framebuffers, optional `EXT_color_buffer_float` targets, bloom, sunrays, and a 3D mesh displaced from a blurred height map.

| Item | Value |
| --- | --- |
| Blood compiler | `0.0.26` (`#9278c48e`) |
| Target | `wasm32-unknown-unknown` cdylib, `--opt z` |
| Module | [`public/fluid.wasm`](public/fluid.wasm) |
| Size | **44734 bytes (43.7 KB)** |
| SHA-256 | `eca186c5b6f553c058adf8ec809228b6e2264ec082d14cc589c7562bae2e00b1` |

The page badge reads the live `.wasm` byte length, so it stays honest after a rebuild.

## Run locally

The committed site in `public/` is static. Any file server works:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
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

The script writes `public/` and `dist/` with `index.html`, `app.js`, `style.css`, and `fluid.wasm`. An unmodified tree built with Blood `0.0.26` and `--opt z` reproduces the committed module byte for byte, including the SHA-256 above.

```sh
blood test
```

Production hosting needs no Node runtime. Point any static host at `public/`.

## Project structure

```text
*.blood              Blood engine, camera, palettes, WASM exports, tests
package.blood        Blood package manifest
web/                 Source HUD and WebGL2 renderer
public/              Built static site, including fluid.wasm
scripts/build.sh     Blood 0.0.26 WASM build and asset copy
docs/                README GIF and screenshots
```

## Contributing

Issues and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for the local build, what to rebuild before you commit, and the license note.

## Credits

- [PavelDoGreat/WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) (MIT) is the inspiration. This project follows that GPU fluid pipeline and keeps Pavel Dobryakov's MIT notice in [LICENSE](LICENSE).
- [Blood](https://github.com/anomalyco/blood) is the language and compiler used for the simulation engine.

## License

MIT. Copyright (c) 2026 Francesco Ciulla. See [LICENSE](LICENSE).
