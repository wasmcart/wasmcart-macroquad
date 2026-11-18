//! # wasmcart-macroquad
//!
//! A [wasmcart](https://github.com/wasmcart/wasmcart) backend for
//! [miniquad](https://github.com/not-fl3/miniquad), and so for
//! [macroquad](https://github.com/not-fl3/macroquad): a macroquad game built
//! for `wasm32-unknown-unknown` becomes a wasmcart cart that runs on every
//! wasmcart host (browser, Node, the SDL player, RetroArch, Android).
//!
//! On the web, miniquad is driven by `gl.js`, a JavaScript loader that
//! supplies its `env` imports (canvas size, clock, console, file loading) and
//! calls its exports (`frame`, `key_down`, `mouse_move`, ...). This crate is
//! that loader, written in Rust and linked into the cart:
//!
//! - miniquad's `env` functions are defined here, so they resolve at link time
//!   instead of becoming imports. The vendored miniquad patch only drops the
//!   `env` import module from those declarations (see `patches/`).
//! - GL goes straight to the host's `gl` import module, which has the same
//!   GLES 3.0 C signatures miniquad already declares.
//! - `wc_render` turns wasmcart pads, keyboard and pointer state into the
//!   miniquad events gl.js would have sent, then calls miniquad's `frame`.
//! - quad-snd's web functions (`audio_*`) are defined here too, backed by a
//!   small software mixer that fills the wasmcart audio ring.
//!
//! A game needs no source changes: `#[macroquad::main]` stays. What it can add
//! is direct pad access ([`pad`]), a pad-to-key map ([`set_pad_keymap`]),
//! rumble ([`rumble`]) and, with the `debug` feature, named debug values
//! ([`debug`]).

#![allow(clippy::missing_safety_doc)]
// Off wasm32 only the pure parts build (for unit tests); the rest is unused.
#![cfg_attr(not(target_arch = "wasm32"), allow(dead_code))]

pub use wasmcart;
pub use wasmcart::{
    WcPad, WC_BTN_A, WC_BTN_B, WC_BTN_DOWN, WC_BTN_GUIDE, WC_BTN_L, WC_BTN_L3, WC_BTN_LEFT,
    WC_BTN_R, WC_BTN_R3, WC_BTN_RIGHT, WC_BTN_SELECT, WC_BTN_START, WC_BTN_UP, WC_BTN_X,
    WC_BTN_Y,
};

pub mod debug;
pub mod keys;

mod decode;
mod global;

#[cfg(target_arch = "wasm32")]
mod audio;
#[cfg(target_arch = "wasm32")]
mod cart;
#[cfg(target_arch = "wasm32")]
mod input;

/// How far a stick must lean (of 32767) before the pad-to-key map counts it
/// as a d-pad press.
pub const STICK_THRESHOLD: i16 = 16384;

/// The default pad-to-key map: `(WC_BTN_* mask, keys::*)`.
///
/// Every connected pad feeds it, and a key reads as held while the keyboard
/// OR any mapped pad button holds it, so a real key and a pad never fight.
/// The left stick also drives the arrow keys past [`STICK_THRESHOLD`].
pub const DEFAULT_KEYMAP: &[(u32, u32)] = &[
    (WC_BTN_UP, keys::UP),
    (WC_BTN_DOWN, keys::DOWN),
    (WC_BTN_LEFT, keys::LEFT),
    (WC_BTN_RIGHT, keys::RIGHT),
    (WC_BTN_A, keys::SPACE),
    (WC_BTN_B, keys::X),
    (WC_BTN_X, keys::Z),
    (WC_BTN_Y, keys::C),
    (WC_BTN_START, keys::ENTER),
    (WC_BTN_SELECT, keys::TAB),
    (WC_BTN_L, keys::Q),
    (WC_BTN_R, keys::E),
];

/// Replace the pad-to-key map. Pass `&[]` to stop pads from producing key
/// events at all (read them with [`pad`] instead).
pub fn set_pad_keymap(map: &'static [(u32, u32)]) {
    global::state().keymap = map;
}

/// The state of pad `index` (0..4) as the host wrote it this frame. A pad
/// that is absent reads as all zeros with `connected == 0`.
pub fn pad(index: usize) -> WcPad {
    #[cfg(target_arch = "wasm32")]
    {
        cart::pads().get(index).copied().unwrap_or_default()
    }
    #[cfg(not(target_arch = "wasm32"))]
    {
        let _ = index;
        WcPad::default()
    }
}

/// True while pad `index` holds any of `mask`'s buttons.
pub fn pad_down(index: usize, mask: u32) -> bool {
    pad(index).buttons & mask != 0
}

/// Left stick of pad `index`, each axis in -1.0..=1.0 (y positive down).
pub fn pad_stick(index: usize) -> (f32, f32) {
    let p = pad(index);
    (p.left_x as f32 / 32767.0, p.left_y as f32 / 32767.0)
}

/// Rumble pad `index` for `duration_ms`. `low`/`high` are 0.0..=1.0 motor
/// strengths. A host or pad without rumble ignores it.
pub fn rumble(index: u32, low: f32, high: f32, duration_ms: u32) {
    wasmcart::wc_pad_rumble(index, low, high, duration_ms);
}

/// Write a line to the host's log.
pub fn log(msg: &str) {
    wasmcart::wc_log(msg);
}

/// The audio rate the mixer runs at (the host's rate, usually 48000).
pub fn sample_rate() -> u32 {
    global::state().sample_rate
}

/// Shader source as miniquad hands it to `glShaderSource`, adjusted for the
/// wasmcart GL surface. Called by the vendored miniquad's `load_shader`.
///
/// wasmcart hosts upgrade `#version 100` shaders to `#version 300 es` and
/// declare a `FragColor` output for `gl_FragColor`. They put that declaration
/// after the shader's last `precision` statement, and when there is none it
/// gets no precision, which GLSL ES 3.00 rejects in a fragment shader.
/// macroquad's shaders qualify every variable (`lowp vec4 color`) and so carry
/// no `precision` statement; GLSL ES 1.00 accepts that because `gl_FragColor`
/// is built in as `mediump`. Giving such a shader the default it implied,
/// `precision mediump float;`, keeps it valid GLSL 100 and makes the upgrade
/// valid GLSL 300 es.
pub fn shader_source(fragment: bool, source: &str) -> std::borrow::Cow<'_, str> {
    use std::borrow::Cow;
    let trimmed = source.trim_start();
    if !fragment || !trimmed.starts_with("#version 100") || source.contains("precision ") {
        return Cow::Borrowed(source);
    }
    let lead = source.len() - trimmed.len();
    let line_end = trimmed.find('\n').map_or(source.len(), |i| lead + i + 1);
    let mut out = String::with_capacity(source.len() + 32);
    out.push_str(&source[..line_end]);
    if line_end == source.len() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str("precision mediump float;\n");
    out.push_str(&source[line_end..]);
    Cow::Owned(out)
}

#[cfg(test)]
mod tests {
    use super::shader_source;

    #[test]
    fn adds_default_precision_to_glsl100_fragment() {
        let s = shader_source(true, "#version 100\nvarying lowp vec4 c;\nvoid main() { gl_FragColor = c; }");
        assert!(s.starts_with("#version 100\nprecision mediump float;\nvarying"));
    }

    #[test]
    fn leaves_vertex_and_explicit_precision_alone() {
        let v = "#version 100\nattribute vec2 p;\nvoid main() {}";
        assert_eq!(shader_source(false, v), v);
        let f = "#version 100\nprecision highp float;\nvoid main() {}";
        assert_eq!(shader_source(true, f), f);
        let es3 = "#version 300 es\nout lowp vec4 o;\nvoid main() {}";
        assert_eq!(shader_source(true, es3), es3);
    }
}
