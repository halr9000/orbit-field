# Orbit Field

Orbit Field is a canvas-first fractal explorer built with [Expo Exact](https://github.com/expo/exact). It opens on a Julia set and includes Mandelbrot, Burning Ship, Newton, Tricorn, and Phoenix studies. Each study starts at a view and palette chosen for its structure. All six are generated locally.

Drag to pan. On a touchscreen, pinch to zoom, twist two fingers to rotate, and double-tap to zoom in at that point. With a mouse, scroll or double-click to zoom at the cursor. The zoom buttons and keyboard’s `+` and `-` keys zoom at the center. The arrow keys pan, and `0` restores the current study’s starting view and orientation. Palette changes preserve the view. **Animate** cycles the colors and **Pause** holds the current colors. Use **Export PNG** for a still, or **Export video** during playback for a three-second MP4. The clip covers one complete color cycle. Use repeat playback to watch the seam continuously. Each export suggests a unique name with the fractal and a UTC timestamp.

## Run from source

Install Bun 1.4.2 and Rustup. Clone Exact separately and check out the revision in `exact-revision.txt`. In the Exact checkout, run `bun install --frozen-lockfile` and `cargo fetch --locked`. Install the SDK’s web toolchain with `rustup toolchain install nightly-2026-08-21 --profile minimal --component rust-src --component llvm-tools`. Set the `EXACT` environment variable to the checkout's absolute path.

```sh
bun exact.mjs web-build --out dist
bun exact.mjs serve dist
bun exact.mjs test web
```

Use the Android, Windows, or Apple toolchains for the respective native builds. `bun "$EXACT/scripts/exact.mjs" setup --check --platform <platform>` reports the platform prerequisites.

## GitHub Actions

The Build Orbit Field workflow runs on pushes, pull requests, and manual dispatches. It pins Exact's source revision and uploads a static web bundle, a debug-key-signed Android APK, the Windows x64 app directory, and iPhone/iPad artifacts for simulators and physical devices. The device IPA needs re-signing before installation. Store distribution requires signing credentials and release packaging.

The pinned Exact checkout requires Android platform 37.2 and build-tools 37.0.0, plus iOS Simulator SDK 27.1 and Swift 6.4 on the Mac runner. The iOS job uses GitHub’s `xcode-27` runner. Exact's Windows host is early-stage.

## Artwork

The renderer in `fractals.ts` is shared by the live Exact canvas and the build-time image generator. Regenerate the bundled first frame and study thumbnails with `bun scripts/render-studies.ts`. The Geist and Instrument Serif fonts are distributed under their bundled Open Font Licenses.
