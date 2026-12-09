# wasmcart-macroquad

Write games in Rust with [macroquad](https://github.com/not-fl3/macroquad).
Ship them as [wasmcart](https://github.com/wasmcart/wasmcart) carts.

A macroquad game built for `wasm32-unknown-unknown` becomes a `.wasc` cart
that runs on every wasmcart host: the browser, Node, the SDL player
(`npx wasmcart`), RetroArch through wasmcart-libretro, and Android. It draws
through the host's GL (WebGL2 / GLES 3.0), reads gamepads, keyboard and
pointer, plays sound through the cart's audio ring, and loads its files from
the cart's assets. No JavaScript, no wasm-bindgen.

```
examples/shapes      macroquad drawing tour   669 KB wasm   91 imports (88 gl, 3 env.wc_*)
examples/starcatch   a small pad game         523 KB wasm   92 imports (88 gl, 4 env.wc_*)
```

The game needs no source changes: `#[macroquad::main]` stays.

## Quick start

```sh
rustup target add wasm32-unknown-unknown
npm install                 # wasmcart-pack and the hosts, for packing and checks
scripts/build.sh            # dist/shapes.wasc, dist/starcatch.wasc
npx wasmcart dist/starcatch.wasc
```

Other Rust ways to write a cart: [wasmcart-rust](https://github.com/wasmcart/wasmcart-rust)
(the bindings this backend is built on, plus raw GL and wgpu) and
[wasmcart-bevy](https://github.com/wasmcart/wasmcart-bevy) (Bevy on the
WebGPU tier).

Complete games: [wasmcart-rust-examples](https://github.com/wasmcart/wasmcart-rust-examples)
has three macroquad games built on this backend (a twin-stick shooter, a
swinging platformer and a 1 to 4 player party game), each a crate to copy.

## Your own game

A game is a normal macroquad binary crate. Point miniquad at this repository's
patched copy and add the backend:

```toml
[dependencies]
macroquad = { version = "0.4", features = ["audio"] }
# Optional: direct pad access, rumble, debug values.
wasmcart-macroquad = { git = "https://github.com/wasmcart/wasmcart-macroquad" }

[patch.crates-io]
miniquad = { git = "https://github.com/wasmcart/wasmcart-macroquad" }

[profile.release]
opt-level = "s"
lto = true
codegen-units = 1
panic = "abort"
strip = true
```

```sh
cargo build --release --target wasm32-unknown-unknown
npx wasmcart-pack --wasm target/wasm32-unknown-unknown/release/mygame.wasm \
  --assets assets --art art/ --name mygame --version 0.1.0 -o mygame.wasc \
  --title "My Game" --description "One or two sentences." --author "Your Name" \
  --controls dpad,a,b,start --width 800 --height 600
npx wasmcart check mygame.wasc     # what the cart still lacks (wasmcart 0.47.0 or later)
npx wasmcart mygame.wasc
```

**Art.** A cart for players carries its own pictures: launchers show them, and
a cart without them is a blank tile. Put `icon.png` (512 x 512, no text),
`cover.png` (2:3, 600 x 900 or more, the name on it) and three to six
`screenshot-N.png` of real play in `art/` and pack with `--art art/`; sizes,
labels and the optional pictures are in
[docs/art.md](https://github.com/wasmcart/wasmcart/blob/main/docs/art.md).
`--title`, `--description` and `--author` are the words shown beside them.
[AGENTS.md](AGENTS.md) is the checklist for an agent making a game: copy it
into the game's project.

The two examples here carry theirs in `examples/<name>/art`:
`scripts/make-art.mjs` draws the icon, cover, background and logo from the
cart's own shapes, colours and font, and `scripts/capture-art.mjs` shoots the
title and the labelled screenshots from the running cart.

The cart's size is the game's `Conf` (`window_width` x `window_height`,
macroquad's default 800x600). With `fullscreen: true` it takes the host's
preferred size when the host gives one. `request_new_screen_size` resizes the
cart at runtime.

## Input

macroquad has no gamepad API, so the backend gives pads two ways in:

**Pads as keys.** Every connected pad drives macroquad's key state, so a game
written for the keyboard plays on a pad unchanged. A key reads as held while
the keyboard or any mapped pad button holds it; the left stick drives the
arrows past half travel.

| pad | key |
|---|---|
| d-pad, left stick | arrow keys |
| A / B / X / Y | Space / X / Z / C |
| Start / Select | Enter / Tab |
| L / R | Q / E |

Change it with `wasmcart_macroquad::set_pad_keymap(&[(WC_BTN_A, keys::Z), ...])`,
or pass `&[]` to turn it off.

**Pads directly.** `wasmcart_macroquad::pad(i)` returns the full pad state
(21 buttons, both sticks, analog triggers); `pad_down(i, mask)` and
`pad_stick(i)` are shorthands, and `rumble(i, low, high, ms)` shakes the pad.

The keyboard (`is_key_down`, `get_char_pressed`) and the pointer
(`mouse_position`, mouse buttons, wheel, and touches as macroquad touches) work
as on the web. Carts declare pointer and keyboard input, since a macroquad
game may read either.

## Sound

`macroquad::audio` works with the `audio` feature: `load_sound`,
`play_sound`, looping, per-sound and per-playback volume, stop. WAV (8/16/24/32
bit PCM and float) is always decoded; Ogg Vorbis needs the backend's default
`ogg` feature. Sounds are resampled to the host's rate and mixed into the
wasmcart audio ring, as many frames each `wc_render` as the host clock says
have passed.

## Files

`load_texture("assets/hero.png")`, `load_sound`, `load_string` and
`load_file` read the cart's assets (`wasmcart-pack --assets <dir>`). As on the
web, a load completes on the next frame.

## Debug values

With the backend's `debug` feature the cart exports wasmcart's opt-in debug
table, and values the game publishes are readable by name from a debug host
(romdev's `wasm({op:'read', name})`, `CartHost.readDebugValue`):

```rust
wasmcart_macroquad::debug::set_f32("ship_x", ship.x);
wasmcart_macroquad::debug::set_i32("score", score);
```

A debug host can also write a value the game reads back, for test switches
such as an autopilot (romdev's `wasm({op:'write', name, value})`,
`CartHost.writeDebugValue`):

```rust
let autopilot = wasmcart_macroquad::debug::input_i32("autopilot", 0) != 0;
```

Without the feature these calls compile to nothing and the cart has no debug
surface. starcatch uses it, which is how its checks drive a bot.

## How it works

On the web, miniquad's wasm backend is driven by `gl.js`: JavaScript that
supplies its `env` imports (canvas size, clock, console, file loads) and calls
its exports (`frame`, `key_down`, `mouse_move`, `file_loaded`, ...).
quad-snd's web backend does the same with `audio.js`. The crate
`crates/wasmcart-macroquad` is those two loaders, written in Rust and linked
into the cart:

- miniquad's and quad-snd's `env` functions are defined in the backend, so
  the linker resolves them inside the cart instead of leaving imports.
- miniquad's GL declarations already have GLES 3.0 C signatures, which is the
  wasmcart `gl` module exactly, so they import from `gl`.
- `wc_init` calls the game's `main`. `#[macroquad::main]` builds the `Conf` and
  calls `miniquad::start`, which stores the event handler and returns, as it
  does under gl.js before `requestAnimationFrame`.
- `wc_render` turns this frame's pads, keys and pointers into the events gl.js
  would have sent, delivers finished file loads, calls miniquad's `frame` (one
  step of macroquad's async main), then mixes audio.
- `now()` is the host clock (`wc_time_t`), so a deterministic replay stays
  deterministic.

The patch to miniquad ([patches/miniquad-0.4.11.patch](patches/miniquad-0.4.11.patch))
is 19 changed lines:

1. `env` declarations lose their import module, so they link against the backend;
   GL declarations import from `gl`.
2. `run()` passes the `Conf` size to the backend (`wasmcart_window_conf`).
3. `load_shader` passes sources through `wasmcart_macroquad::shader_source`.
   wasmcart hosts upgrade `#version 100` shaders to `#version 300 es` and put
   the new `FragColor` output after the shader's last `precision` statement;
   macroquad's shaders have none, and an output with no precision does not
   compile. The backend adds the `precision mediump float;` that GLSL 100
   implied.
4. miniquad depends on the backend on wasm32 and links it (`extern crate`), so
   a game needs nothing beyond the `[patch]` line.

quad-snd and macroquad are unpatched.

`scripts/vendor-miniquad.sh --check` proves `vendor/miniquad` is upstream plus
the patch. To move to a new miniquad, apply the patch to the new release,
regenerate it, and run the gate.

## Checks

```sh
scripts/test.sh
```

1. Unit tests: WAV decoding and resampling, the shader source fix.
2. `vendor/miniquad` is miniquad 0.4.11 plus the patch.
3. Build and pack both examples.
4. On the Node host (`CartHost`, real GL): imports are only `env.wc_*`, `gl.*`
   and `wasi*` with nothing from wasm-bindgen; shapes draws known colours at
   known places, draws the texture from its assets, and moves; a bot on pad 0
   starts starcatch, steers and scores, and the music reaches the audio ring.
5. In headless Chromium (`CartHostWeb`, the browser's WebGL2): the same pixels
   and motion, and pad input starting and steering starcatch.

Every check has a control that must fail: a cart importing a gl.js function,
a black frame, a frame compared with itself, a run with no input, a silent
cart.

## Known gaps

- `Texture2D::grab_screen` uses `glCopyTexImage2D`, which wasmcart's GL
  surface does not provide (the host stubs it). Render to a render target
  instead.
- `TextureFormat::Alpha` textures upload as `GL_ALPHA`, which wasmcart hosts
  turn into a red-channel `R8` texture, so the value reads from `.r`, not `.a`.
  macroquad's own text and shapes do not use them.
- Clipboard, cursor icons, cursor grab and fullscreen toggling are no-ops:
  wasmcart has no host calls for them.
- Only binary crates: the backend calls the game's `main`.

## License

MIT for this repository's code. `vendor/miniquad` is miniquad, MIT or
Apache-2.0, with its own license files. Example assets are generated by
`scripts/gen-assets.mjs` and are CC0.
