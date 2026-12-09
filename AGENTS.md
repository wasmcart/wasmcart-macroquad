# Making a wasmcart cart with macroquad: notes for agents

For an agent building a macroquad game as a wasmcart cart (`.wasc`). Copy
this file into the game's project. Working on the backend itself (this
repository) instead: the gate is `scripts/test.sh`, described in the README
under "Checks".

## The loop

The game is an ordinary macroquad binary crate; its `Cargo.toml` is in the
README under "Your own game" (the `[patch.crates-io] miniquad` line is what
makes it a cart).

```sh
rustup target add wasm32-unknown-unknown    # once
cargo build --release --target wasm32-unknown-unknown
npx wasmcart-pack --wasm target/wasm32-unknown-unknown/release/mygame.wasm \
  --assets assets --art art/ --name mygame --version 0.1.0 -o mygame.wasc \
  --title "My Game" --description "One or two sentences." --author "Your Name" \
  --controls dpad,a,b,start --width 800 --height 600
npx wasmcart check mygame.wasc            # what the cart still lacks (--strict exits 1, for CI)
npx wasmcart mygame.wasc                  # play: window, audio, gamepad
npx wasmcart mygame.wasc --frames 300 --shot out.png   # headless: 300 frames, then a PNG
```

`wasmcart check` and the checklist after a pack need wasmcart 0.47.0 or later.

In this repository, an example is `examples/<name>/` and `scripts/build.sh
<name>` builds and packs it into `dist/<name>.wasc`: `scripts/pack.mjs`
takes `title`, `description`, `author`, `controls`, `players`, `width` and
`height` from the example's `cart.json`, its files from `assets/` and its
launcher art from `art/` once that holds a picture.

## A cart is not done until

- [ ] it carries its art: `icon`, `cover`, 3 to 6 labelled `screenshots`
      (and ideally `background`, `logo`, `title`) in `art/`
- [ ] the manifest has `title`, `description` and `author`
- [ ] `npx wasmcart check mygame.wasc` shows no `[ ]` or `[!]` lines
- [ ] you have LOOKED at frames from the packed `.wasc`: a cart that builds
      and runs 30 frames can still draw nothing
- [ ] every screen plays on a gamepad alone (keyboard and touch are extras)
- [ ] `--controls` names the buttons the game reads, so on-screen pads match

## Art

Launchers, play.wasmcart.org, ES-DE and RetroArch show the pictures a cart
carries, with no scraping. A cart without them is a blank tile. Full guide:
[docs/art.md](https://github.com/wasmcart/wasmcart/blob/main/docs/art.md).

| file in `art/` | shape | size |
|---|---|---|
| `icon.png` | square, no text, subject in the centre 80% circle | 512 x 512 (min 256) |
| `cover.png` / `.jpg` | portrait 2:3, the game's name on it, large | 600 x 900 or more |
| `screenshot-1.png` ... | real play | the cart's resolution |
| `background.jpg` | 16:9 key art, no text | 1920 x 1080 |
| `logo.png` | the name, transparent, wider than tall | 1280 wide |
| `title.png` | the title screen as the game shows it | the cart's resolution |

- Screenshots and the title come from the running cart:
  `npx wasmcart mygame.wasc --frames 600 --shot art/screenshot-1.png`, or play
  it with `--term --shot art/screenshot-2.png` and quit with `q` to keep that
  frame. Never mock-ups.
- Label the screenshots in `art/art.json`:
  `{"screenshots":[{"path":"screenshot-1.png","label":"Trading in a busy harbour"}]}`
  (with an art.json, name every file there: it replaces the by-name lookup).
- Icon, cover, background and logo are drawn or rendered art: make them from
  the game's own assets and look, at the sizes above.
- Never commit placeholder images into `art/`: whatever is there ships.

## macroquad specifics

- No source changes: `#[macroquad::main]` stays. Only binary crates work
  (the backend calls the game's `main`). No `wasm-bindgen`.
- The cart's size is the game's `Conf` (`window_width` x `window_height`,
  800 x 600 by default). Pass the same numbers as `--width`/`--height`.
- Pads drive macroquad's keys by default (d-pad and left stick = arrows,
  A/B/X/Y = Space/X/Z/C, Start/Select = Enter/Tab, L/R = Q/E), so a keyboard
  game plays on a pad. For sticks, triggers, several players or rumble read
  `wasmcart_macroquad::pad(i)` and call `set_pad_keymap(&[])`.
- Read every connected pad and merge them, so any pad plays and an idle
  second pad changes nothing.
- The host draws any on-screen pad; never draw one.
- Files: `load_texture("assets/hero.png")`, `load_sound`, `load_string` read
  what `--assets` packed. A load completes on the next frame.
- Sound: macroquad's `audio` feature. WAV always; Ogg with the backend's
  default `ogg` feature.
- Not available: `Texture2D::grab_screen` (draw to a render target),
  clipboard, cursor icons and grab, fullscreen toggling.
- Test switches (an autopilot) and values for checks: the backend's `debug`
  feature, `wasmcart_macroquad::debug::set_i32` / `input_i32`.

## Checking on a host

- `npx wasmcart test` plays the test cart: pads, touch, keyboard, sound and
  saves, to tell a host problem from a game problem.
- `--seed n` makes a run deterministic (fixed clock, seeded RNG): use it to
  compare frames between
  builds.
- Test the packed `.wasc`, and in a browser host as well as Node when the
  game targets the web.
- Read every warning the pack prints, and the checklist after it.

## References

- [wasmcart-macroquad README](https://github.com/wasmcart/wasmcart-macroquad#readme): setup, input, sound, files, known gaps
- [wasmcart-rust-examples](https://github.com/wasmcart/wasmcart-rust-examples): complete macroquad games with art, each a crate to copy
- [Making a cart, for agents](https://github.com/wasmcart/wasmcart/blob/main/docs/AGENTS-cart.md): the language-neutral version of this file
- [SPEC.md](https://github.com/wasmcart/wasmcart/blob/main/SPEC.md): the cart ABI and manifest
- [docs/art.md](https://github.com/wasmcart/wasmcart/blob/main/docs/art.md), [docs/input.md](https://github.com/wasmcart/wasmcart/blob/main/docs/input.md)
- [wasmcart-pack flags](https://github.com/wasmcart/wasmcart#wasmcart-pack)
