//! Backend state. A wasmcart cart runs on one thread and the host calls its
//! exports one at a time, so a plain cell is enough.

use std::cell::UnsafeCell;
use std::collections::HashMap;

pub struct State {
    pub keymap: &'static [(u32, u32)],
    pub sample_rate: u32,
    /// Keys miniquad has been told are down (sokol key codes).
    pub keys_down: Vec<u32>,
    pub mouse: (i16, i16),
    pub mouse_buttons: u8,
    pub touches: [(bool, i16, i16); 10],
    /// fs_load_file results waiting for miniquad's `file_loaded`.
    pub files: HashMap<u32, Option<Vec<u8>>>,
    pub pending_files: Vec<u32>,
    pub next_file: u32,
}

pub struct Global(UnsafeCell<Option<State>>);

// SAFETY: wasm32-unknown-unknown carts are single threaded; the host never
// re-enters an export while another is running.
unsafe impl Sync for Global {}

static STATE: Global = Global(UnsafeCell::new(None));

#[allow(clippy::mut_from_ref)]
pub fn state() -> &'static mut State {
    // SAFETY: see `Global`.
    let slot = unsafe { &mut *STATE.0.get() };
    slot.get_or_insert_with(|| State {
        keymap: crate::DEFAULT_KEYMAP,
        sample_rate: 48000,
        keys_down: Vec::new(),
        mouse: (-1, -1),
        mouse_buttons: 0,
        touches: [(false, 0, 0); 10],
        files: HashMap::new(),
        pending_files: Vec::new(),
        next_file: 1,
    })
}
