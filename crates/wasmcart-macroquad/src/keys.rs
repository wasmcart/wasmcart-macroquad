//! miniquad key codes (sokol numbering, what miniquad's `key_down` export
//! takes), for building a pad-to-key map. They match macroquad's `KeyCode`.

pub const SPACE: u32 = 32;
pub const APOSTROPHE: u32 = 39;
pub const COMMA: u32 = 44;
pub const MINUS: u32 = 45;
pub const PERIOD: u32 = 46;
pub const SLASH: u32 = 47;
pub const KEY0: u32 = 48;
pub const KEY1: u32 = 49;
pub const KEY9: u32 = 57;
pub const SEMICOLON: u32 = 59;
pub const EQUAL: u32 = 61;
pub const A: u32 = 65;
pub const C: u32 = 67;
pub const D: u32 = 68;
pub const E: u32 = 69;
pub const Q: u32 = 81;
pub const S: u32 = 83;
pub const W: u32 = 87;
pub const X: u32 = 88;
pub const Z: u32 = 90;
pub const LEFT_BRACKET: u32 = 91;
pub const BACKSLASH: u32 = 92;
pub const RIGHT_BRACKET: u32 = 93;
pub const GRAVE: u32 = 96;
pub const ESCAPE: u32 = 256;
pub const ENTER: u32 = 257;
pub const TAB: u32 = 258;
pub const BACKSPACE: u32 = 259;
pub const INSERT: u32 = 260;
pub const DELETE: u32 = 261;
pub const RIGHT: u32 = 262;
pub const LEFT: u32 = 263;
pub const DOWN: u32 = 264;
pub const UP: u32 = 265;
pub const PAGE_UP: u32 = 266;
pub const PAGE_DOWN: u32 = 267;
pub const HOME: u32 = 268;
pub const END: u32 = 269;
pub const CAPS_LOCK: u32 = 280;
pub const F1: u32 = 290;
pub const KP0: u32 = 320;
pub const KP_DECIMAL: u32 = 330;
pub const KP_DIVIDE: u32 = 331;
pub const KP_MULTIPLY: u32 = 332;
pub const KP_SUBTRACT: u32 = 333;
pub const KP_ADD: u32 = 334;
pub const KP_ENTER: u32 = 335;
pub const LEFT_SHIFT: u32 = 340;
pub const LEFT_CONTROL: u32 = 341;
pub const LEFT_ALT: u32 = 342;
pub const LEFT_SUPER: u32 = 343;
pub const RIGHT_SHIFT: u32 = 344;
pub const RIGHT_CONTROL: u32 = 345;
pub const RIGHT_ALT: u32 = 346;
pub const RIGHT_SUPER: u32 = 347;

/// USB HID scancode (what a wasmcart host reports) to miniquad key code, and
/// the character it types unshifted and shifted (0 = none).
pub(crate) fn from_hid(hid: u8) -> (u32, u8, u8) {
    match hid {
        0x04..=0x1D => {
            let c = b'a' + (hid - 0x04);
            (A + (hid - 0x04) as u32, c, c.to_ascii_uppercase())
        }
        0x1E..=0x26 => {
            const SHIFTED: &[u8; 9] = b"!@#$%^&*(";
            let n = hid - 0x1E;
            (KEY1 + n as u32, b'1' + n, SHIFTED[n as usize])
        }
        0x27 => (KEY0, b'0', b')'),
        0x28 => (ENTER, 0, 0),
        0x29 => (ESCAPE, 0, 0),
        0x2A => (BACKSPACE, 0, 0),
        0x2B => (TAB, 0, 0),
        0x2C => (SPACE, b' ', b' '),
        0x2D => (MINUS, b'-', b'_'),
        0x2E => (EQUAL, b'=', b'+'),
        0x2F => (LEFT_BRACKET, b'[', b'{'),
        0x30 => (RIGHT_BRACKET, b']', b'}'),
        0x31 => (BACKSLASH, b'\\', b'|'),
        0x33 => (SEMICOLON, b';', b':'),
        0x34 => (APOSTROPHE, b'\'', b'"'),
        0x35 => (GRAVE, b'`', b'~'),
        0x36 => (COMMA, b',', b'<'),
        0x37 => (PERIOD, b'.', b'>'),
        0x38 => (SLASH, b'/', b'?'),
        0x39 => (CAPS_LOCK, 0, 0),
        0x3A..=0x45 => (F1 + (hid - 0x3A) as u32, 0, 0),
        0x49 => (INSERT, 0, 0),
        0x4A => (HOME, 0, 0),
        0x4B => (PAGE_UP, 0, 0),
        0x4C => (DELETE, 0, 0),
        0x4D => (END, 0, 0),
        0x4E => (PAGE_DOWN, 0, 0),
        0x4F => (RIGHT, 0, 0),
        0x50 => (LEFT, 0, 0),
        0x51 => (DOWN, 0, 0),
        0x52 => (UP, 0, 0),
        0x54 => (KP_DIVIDE, b'/', b'/'),
        0x55 => (KP_MULTIPLY, b'*', b'*'),
        0x56 => (KP_SUBTRACT, b'-', b'-'),
        0x57 => (KP_ADD, b'+', b'+'),
        0x58 => (KP_ENTER, 0, 0),
        0x59..=0x61 => {
            let n = hid - 0x59;
            (KP0 + 1 + n as u32, b'1' + n, b'1' + n)
        }
        0x62 => (KP0, b'0', b'0'),
        0x63 => (KP_DECIMAL, b'.', b'.'),
        0xE0 => (LEFT_CONTROL, 0, 0),
        0xE1 => (LEFT_SHIFT, 0, 0),
        0xE2 => (LEFT_ALT, 0, 0),
        0xE3 => (LEFT_SUPER, 0, 0),
        0xE4 => (RIGHT_CONTROL, 0, 0),
        0xE5 => (RIGHT_SHIFT, 0, 0),
        0xE6 => (RIGHT_ALT, 0, 0),
        0xE7 => (RIGHT_SUPER, 0, 0),
        _ => (0, 0, 0),
    }
}
