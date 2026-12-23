# Intloom Studio

This workspace contains a minimal Electrobun desktop shell with a React view, Vite build and Tailwind setup. It displays a placeholder page without starting a Kernel service.

```sh
bun run --cwd apps/studio dev:web
bun run --cwd apps/studio build
bun run --cwd apps/studio typecheck
```

Use `bun run --cwd apps/studio dev` for native development. The local desktop build scripts require Electrobun's platform dependencies. There is no automated installer release.

For a local installer, run `bun run --cwd apps/studio desktop:release`. On macOS, `INTLOOM_SIGN_MAC=1` enables signing and notarization. The [previous signing job](https://github.com/ole3021/intloom/blob/662623b8af7fce58874989cb8a87bce1b1338063/.github/workflows/app-release.yml#L50-L75) shows the temporary keychain and Electrobun credentials it used. Its installer acceptance tests have been retired.

Electrobun reads updates from GitHub's `releases/latest/download` URL. npm releases leave that pointer unchanged so desktop clients keep finding the installer assets.
