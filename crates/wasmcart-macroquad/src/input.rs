//! wasmcart input state to miniquad events, the job gl.js's DOM listeners do
//! on the web. wasmcart hands the cart a snapshot each frame; miniquad wants
//! edges, so each frame is diffed against the last.

use wasmcart::*;

use crate::cart::{keys, pads, pointers, wheel};
use crate::global::state;

extern "C" {
    fn key_down(key: u32, modifiers: u32, repeat: bool);
    fn key_up(key: u32, modifiers: u32);
    fn key_press(key: u32);
    fn mouse_move(x: i32, y: i32);
    fn mouse_down(x: i32, y: i32, btn: i32);
    fn mouse_up(x: i32, y: i32, btn: i32);
    fn mouse_wheel(dx: i32, dy: i32);
    fn touch(phase: u32, id: u32, x: f32, y: f32);
}

// sokol modifier bits, as miniquad's translate_mod reads them.
const MOD_SHIFT: u32 = 1;
const MOD_CTRL: u32 = 2;
const MOD_ALT: u32 = 4;
const MOD_SUPER: u32 = 8;

// sokol touch phases.
const TOUCH_BEGAN: u32 = 10;
const TOUCH_MOVED: u32 = 11;
const TOUCH_ENDED: u32 = 12;

pub fn pump() {
    pump_keys();
    pump_pointer();
}

fn pump_keys() {
    let st = state();
    let kb = keys();

    // What should be held now: real keys plus whatever the pads map to.
    let mut want: Vec<u32> = Vec::with_capacity(16);
    let mut typed: Vec<u8> = Vec::new();
    let shift = key_is_down(kb, key::LSHIFT) || key_is_down(kb, key::RSHIFT);
    for hid in 0u16..256 {
        let hid = hid as u8;
        if !key_is_down(kb, hid) {
            continue;
        }
        let (code, lower, upper) = crate::keys::from_hid(hid);
        if code == 0 || want.contains(&code) {
            continue;
        }
        want.push(code);
        if !st.keys_down.contains(&code) {
            let ch = if shift { upper } else { lower };
            if ch != 0 {
                typed.push(ch);
            }
        }
    }
    let mut buttons = 0u32;
    for p in pads().iter().filter(|p| p.connected != 0) {
        buttons |= p.buttons;
        if p.left_x <= -crate::STICK_THRESHOLD {
            buttons |= WC_BTN_LEFT;
        }
        if p.left_x >= crate::STICK_THRESHOLD {
            buttons |= WC_BTN_RIGHT;
        }
        if p.left_y <= -crate::STICK_THRESHOLD {
            buttons |= WC_BTN_UP;
        }
        if p.left_y >= crate::STICK_THRESHOLD {
            buttons |= WC_BTN_DOWN;
        }
    }
    for &(mask, code) in st.keymap {
        if buttons & mask != 0 && !want.contains(&code) {
            want.push(code);
        }
    }

    let mut mods = 0;
    if shift {
        mods |= MOD_SHIFT;
    }
    if key_is_down(kb, key::LCTRL) || key_is_down(kb, key::RCTRL) {
        mods |= MOD_CTRL;
    }
    if key_is_down(kb, key::LALT) || key_is_down(kb, key::RALT) {
        mods |= MOD_ALT;
    }
    if key_is_down(kb, key::LMETA) || key_is_down(kb, key::RMETA) {
        mods |= MOD_SUPER;
    }

    let released: Vec<u32> = st
        .keys_down
        .iter()
        .copied()
        .filter(|k| !want.contains(k))
        .collect();
    let pressed: Vec<u32> = want
        .iter()
        .copied()
        .filter(|k| !st.keys_down.contains(k))
        .collect();
    st.keys_down = want;

    for k in released {
        unsafe { key_up(k, mods) };
    }
    for k in pressed {
        unsafe { key_down(k, mods, false) };
    }
    for ch in typed {
        unsafe { key_press(ch as u32) };
    }
}

fn pump_pointer() {
    let st = state();
    let ps = pointers();

    // Slot 0 is the mouse.
    let m = ps[0];
    if m.active != 0 {
        if (m.x, m.y) != st.mouse {
            st.mouse = (m.x, m.y);
            unsafe { mouse_move(m.x as i32, m.y as i32) };
        }
        // wasmcart bits: 0 primary, 1 secondary, 2 middle.
        // miniquad buttons: 0 left, 1 right, 2 middle.
        for (bit, btn) in [(1u8, 0i32), (2, 1), (4, 2)] {
            let now = m.buttons & bit != 0;
            let was = st.mouse_buttons & bit != 0;
            if now && !was {
                unsafe { mouse_down(m.x as i32, m.y as i32, btn) };
            } else if was && !now {
                unsafe { mouse_up(m.x as i32, m.y as i32, btn) };
            }
        }
        st.mouse_buttons = m.buttons;
    } else if st.mouse_buttons != 0 {
        let (x, y) = st.mouse;
        for (bit, btn) in [(1u8, 0i32), (2, 1), (4, 2)] {
            if st.mouse_buttons & bit != 0 {
                unsafe { mouse_up(x as i32, y as i32, btn) };
            }
        }
        st.mouse_buttons = 0;
    }

    // Slots 1..10 are touch contacts.
    for (i, p) in ps.iter().enumerate().skip(1) {
        let (was, _, _) = st.touches[i];
        let down = p.active != 0 && p.buttons & 1 != 0;
        let (x, y) = (p.x as f32, p.y as f32);
        if down && !was {
            unsafe { touch(TOUCH_BEGAN, i as u32, x, y) };
        } else if down && (p.x, p.y) != (st.touches[i].1, st.touches[i].2) {
            unsafe { touch(TOUCH_MOVED, i as u32, x, y) };
        } else if !down && was {
            let (_, ox, oy) = st.touches[i];
            unsafe { touch(TOUCH_ENDED, i as u32, ox as f32, oy as f32) };
        }
        st.touches[i] = (down, p.x, p.y);
    }

    let w = wheel();
    if w.dx != 0 || w.dy != 0 {
        unsafe { mouse_wheel(w.dx, w.dy) };
    }
}
