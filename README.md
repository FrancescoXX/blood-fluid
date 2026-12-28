# Blood Fluid

A 3D browser fluid simulation. The Navier-Stokes controller, splat physics, attract mode, camera math, and color presets are written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly. A small WebGL2 host draws the result on desktop and mobile.

Inspired by [PavelDoGreat/WebGL-Fluid-Simulation](https://github.com/PavelDoGreat/WebGL-Fluid-Simulation) (MIT). This project keeps that GPU fluid pipeline and adds a Blood engine, a 3D orbit camera, heightfield lighting, bloom, sunrays, and extra presets.

## Screenshots

![3D Blood preset](docs/screenshot-3d.png)

![2D Neon swirls](docs/screenshot-2d.png)

![Neon 3D pool](docs/screenshot-neon.png)

![Mobile layout](docs/screenshot-mobile.png)

## Blood and WASM

| Item | Value |
| --- | --- |
| Blood compiler | `0.0.26` (`#9278c48e`) |
| Target | `wasm32-unknown-unknown` |
| Module | `public/fluid.wasm` |
| Size | **44734 bytes (43.7 KB)** |

The page badge reads the live `.wasm` byte length, so it stays honest after a rebuild.

Blood owns:

- simulation parameters and the Navier-Stokes pass schedule
- pointer and emitter splats
- attract-mode swirls
- 3D orbit / hit-test math
- Blood, Neon, Cyberpunk, Aurora, and Liquid Chrome presets

`web/app.js` is only the WebGL2 bridge: it loads the module, runs the scheduled GPU passes, and draws the HUD.

## Run

The built site is static. Any file server works:

```sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Open http://127.0.0.1:4173/

- Drag to stir
- Space for a multi-splat burst
- Right-drag or two fingers to orbit in 3D
- Scroll or pinch to zoom
- Toggle **3D orbit** / **2D flat**

## Build

Needs Blood `0.0.26`, Clang, and `wasm-ld`.

```sh
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
sh install.sh
export PATH="$HOME/.blood/bin:$PATH"

# Debian/Ubuntu
sudo apt-get install -y clang lld

./scripts/build.sh
```

The script writes `public/` and `dist/` with `index.html`, `app.js`, `style.css`, and `fluid.wasm`. Production hosting needs no Node runtime.

```sh
blood test
```

## License

MIT. See [LICENSE](LICENSE).

The fluid method and several shader ideas follow Pavel Dobryakov's WebGL Fluid Simulation, used as inspiration and credited here. Blood itself is a separate project by Anomaly.
