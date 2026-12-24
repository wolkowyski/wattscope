# Development

*[Español](DEVELOPMENT.md)*

## Build and test

With [Rust](https://rustup.rs) installed:

```powershell
cargo run --release
```

```powershell
cargo test
```

```powershell
node --test "web/*/*.test.js" web/page.test.js
```

```powershell
node --test web/browser.test.js
```

The ones of the page use Node, without packages. They check the sums of the history, that no part of the drawing goes through another one (in every case, board and cooling) and that everything is in both languages. The last one opens the demo in the Chrome or the Edge that you have, without a window, and checks that every page works without mistakes, fits from a phone to a big monitor and can be read with every ink.

## The pictures of the README

`node scripts/pictures.js` takes the pictures again, in both languages, and only one of them with its name after it. The ones that move (`flow`, `parts` and `part`) are put together with Python and [Pillow](https://pillow.readthedocs.io).

`node scripts/drawings.js` makes the drawings, the buttons and the icons, for light and for dark.

## The list of supplies

It comes from the [official export of 80 PLUS](https://www.clearesult.com/80plus/certified-psus/all-certified-psus). To update it, download it and run `py scripts/psu_list.py <file>`.

## The demo

`node demo/build.mjs target/demo` puts together the same page with some minutes recorded on the PC where it is made and a sample history, with nothing behind it: any file server shows it. The *Demo* workflow publishes it on GitHub Pages.

## Publishing a version

When a `v*` tag is pushed, GitHub builds the program, checks that it starts and prepares a draft with what `CHANGELOG.md` and `CHANGELOG.en.md` say about that version. It still has to be signed, and that publishes it:

```powershell
.\packaging\sign.ps1 -Version 1.0.0
```

`packaging/winget.ps1 -Version 1.0.0` writes and validates the winget manifests of a version that is already published.
