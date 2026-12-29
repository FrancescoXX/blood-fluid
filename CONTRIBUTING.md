# Contributing

Thanks for helping with Blood Fluid.

## Setup

Install Blood `0.0.26`, Clang, and `wasm-ld`, then build:

```sh
./scripts/build.sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory public
```

Run the Blood tests with `blood test`.

## What to change

- Simulation, camera, presets, and the WASM ABI live in the `*.blood` files.
- WebGL2 shaders, the HUD, and input live in `web/`.
- `public/` is the built static site. Rebuild it before you commit a Blood or web change so `public/fluid.wasm` stays in sync.

## Pull requests

1. Keep the Blood engine as the source of truth for simulation state.
2. Rebuild with Blood `0.0.26` and `--opt z` so the committed WASM stays reproducible.
3. Describe the visual or control change in the pull request, and include a screenshot when the look changes.

By contributing, you agree that your changes are licensed under the MIT License in [LICENSE](LICENSE).
