//! Named debug values (wasmcart's opt-in debug ABI).
//!
//! With the `debug` feature, the cart exports `wc_debug_state` and sets
//! `WC_FLAG_DEBUG`, and every value published here is readable by name from a
//! debug host: romdev's `wasm({op:'read', name})`, the wasmcart CLI. Without
//! the feature these calls compile to nothing and the cart carries no debug
//! surface at all, as the spec requires.
//!
//! macroquad game state usually lives in locals of the async main, so values
//! are published by copy, once a frame:
//!
//! ```ignore
//! wasmcart_macroquad::debug::set_f32("player.x", player.x);
//! wasmcart_macroquad::debug::set_i32("score", score);
//! ```
//!
//! A host write lands in the copy, not in the game: these are read-outs.

/// Publish an `f32` under `name`.
#[inline]
pub fn set_f32(name: &'static str, value: f32) {
    #[cfg(all(feature = "debug", target_arch = "wasm32"))]
    imp::set(name, imp::F32, value.to_bits() as u64);
    #[cfg(not(all(feature = "debug", target_arch = "wasm32")))]
    let _ = (name, value);
}

/// Publish an `i32` under `name`.
#[inline]
pub fn set_i32(name: &'static str, value: i32) {
    #[cfg(all(feature = "debug", target_arch = "wasm32"))]
    imp::set(name, imp::I32, value as u32 as u64);
    #[cfg(not(all(feature = "debug", target_arch = "wasm32")))]
    let _ = (name, value);
}

/// Publish a `u32` under `name`.
#[inline]
pub fn set_u32(name: &'static str, value: u32) {
    #[cfg(all(feature = "debug", target_arch = "wasm32"))]
    imp::set(name, imp::U32, value as u64);
    #[cfg(not(all(feature = "debug", target_arch = "wasm32")))]
    let _ = (name, value);
}

#[cfg(all(feature = "debug", target_arch = "wasm32"))]
mod imp {
    pub const U32: u8 = 4;
    pub const I32: u8 = 5;
    pub const F32: u8 = 6;
    const MAX: usize = 32;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Field {
        name_ptr: u32,
        value_ptr: u32,
        ty: u8,
        _pad: [u8; 3],
        len: u32,
    }

    const EMPTY: Field = Field { name_ptr: 0, value_ptr: 0, ty: 0, _pad: [0; 3], len: 0 };

    // One spare entry keeps the table NUL-terminated when full.
    static mut TABLE: [Field; MAX + 1] = [EMPTY; MAX + 1];
    static mut VALUES: [u32; MAX] = [0; MAX];
    static mut NAMES: [&str; MAX] = [""; MAX];
    static mut COUNT: usize = 0;

    pub fn set(name: &'static str, ty: u8, bits: u64) {
        // SAFETY: single threaded; the host reads the table between frames.
        unsafe {
            let names = &mut *core::ptr::addr_of_mut!(NAMES);
            let count = &mut *core::ptr::addr_of_mut!(COUNT);
            let values = &mut *core::ptr::addr_of_mut!(VALUES);
            let slot = match names[..*count].iter().position(|n| *n == name) {
                Some(i) => i,
                None => {
                    if *count == MAX {
                        return;
                    }
                    let i = *count;
                    // The ABI wants a NUL-terminated name; leak one copy per field.
                    let mut z = String::with_capacity(name.len() + 1);
                    z.push_str(name);
                    z.push('\0');
                    let z: &'static str = Box::leak(z.into_boxed_str());
                    names[i] = name;
                    let table = &mut *core::ptr::addr_of_mut!(TABLE);
                    table[i] = Field {
                        name_ptr: z.as_ptr() as u32,
                        value_ptr: core::ptr::addr_of!(values[i]) as u32,
                        ty,
                        _pad: [0; 3],
                        len: 1,
                    };
                    *count += 1;
                    i
                }
            };
            values[slot] = bits as u32;
        }
    }

    #[no_mangle]
    pub extern "C" fn wc_debug_state() -> *const u8 {
        core::ptr::addr_of!(TABLE) as *const u8
    }
}
