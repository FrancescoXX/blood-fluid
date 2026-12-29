# Contributing

Thanks for helping with Blood Fluid.

## Setup

Install Blood `0.0.26`, Clang, and `wasm-ld`, then build:

```sh
./scripts/build.sh
python3 -m http.server 4173 --bind 127.0.0.1 --directory web
```

Run the Blood tests with `blood test`.

## What to change

- Simulation, camera, presets, input, gestures, adaptive quality, and UI state live in the `*.blood` files.
- `web/app.js` is the WebGL2 and DOM bridge. `web/index.html` and `web/style.css` are the page.
- Rebuild before you commit a Blood change so `web/fluid.wasm` stays in sync. `public/` is generated and gitignored.

## Pull requests

1. Keep the Blood engine as the source of truth for simulation state.
2. Rebuild with Blood `0.0.26` and `--opt z` so the committed WASM stays reproducible.
3. Describe the visual or control change in the pull request, and include a screenshot when the look changes.

By contributing, you agree that your changes are licensed under the MIT License in [LICENSE](LICENSE).
