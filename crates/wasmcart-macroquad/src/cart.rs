//! The cart: wasmcart exports, and the `env` functions miniquad's web
//! backend expects gl.js to provide.

use std::ffi::{c_char, CStr};

use wasmcart::*;

#[cfg(feature = "debug")]
const DEBUG_FLAG: u32 = WC_FLAG_DEBUG;
#[cfg(not(feature = "debug"))]
const DEBUG_FLAG: u32 = 0;

// 800x600 is macroquad's default window. The real size arrives from the
// game's `Conf` through `wasmcart_window_conf` during wc_init, which the host
// re-reads afterwards. A GL cart's frame is the GL default framebuffer, so
// the fb_ptr buffer is never drawn; it stays at 1x1.
wc_cart!(
    1,
    1,
    gpu_api: WC_GPU_API_WEBGL2,
    flags: WC_FLAG_POINTER | WC_FLAG_KEYBOARD | DEBUG_FLAG,
    panic_handler: false
);

static mut WHEEL: WcWheel = WcWheel { dx: 0, dy: 0 };

pub(crate) fn wheel() -> &'static WcWheel {
    // SAFETY: single threaded; the host writes it between frames.
    unsafe { &*core::ptr::addr_of!(WHEEL) }
}

// miniquad's exports, the ones gl.js calls. They are defined (#[no_mangle])
// in miniquad and resolve at link time.
extern "C" {
    fn main(argc: i32, argv: *const *const u8) -> i32;
    fn frame();
    fn resize(width: i32, height: i32);
    fn focus(has_focus: bool);
    fn file_loaded(file_id: u32);
}

fn set_cart_size(width: i32, height: i32) {
    let i = info();
    i.width = width.max(1) as u32;
    i.height = height.max(1) as u32;
}

// ─── wasmcart exports ───────────────────────────────────────────────────

#[no_mangle]
pub extern "C" fn wc_init() {
    let i = info();
    i.width = 800;
    i.height = 600;
    i.wheel_ptr = core::ptr::addr_of!(WHEEL) as u32;
    let rate = host_info().audio_sample_rate;
    if rate != 0 {
        crate::global::state().sample_rate = rate;
    }
    i.audio_sample_rate = crate::global::state().sample_rate;
    // The game's fn main: #[macroquad::main] builds the Conf and calls
    // miniquad::start, whose wasm backend stores the event handler and
    // returns, exactly as it does under gl.js before requestAnimationFrame.
    unsafe {
        main(0, core::ptr::null());
    }
}

#[no_mangle]
pub extern "C" fn wc_render() {
    let st = crate::global::state();
    // Files miniquad asked for last frame: their callbacks were registered
    // after fs_load_file returned, so they are delivered now.
    let ready = core::mem::take(&mut st.pending_files);
    for id in ready {
        unsafe { file_loaded(id) };
    }
    crate::input::pump();
    unsafe { frame() };
    crate::audio::mix();
}

#[no_mangle]
pub extern "C" fn wc_on_focus_lost() {
    unsafe { focus(false) };
}

#[no_mangle]
pub extern "C" fn wc_on_focus_gained() {
    unsafe { focus(true) };
}

/// Memory the host writes into (glGetString). Blocks carry their size and
/// alignment in front, because `wc_free` gets only the pointer. Same scheme
/// as wasmcart's `rust/wasmcart-alloc`.
#[no_mangle]
pub unsafe extern "C" fn wc_alloc(size: usize, align: usize) -> *mut u8 {
    use std::alloc::{alloc, Layout};
    if !align.is_power_of_two() {
        return core::ptr::null_mut();
    }
    let align = align.max(8);
    let Some(total) = size.checked_add(align) else {
        return core::ptr::null_mut();
    };
    let Ok(layout) = Layout::from_size_align(total, align) else {
        return core::ptr::null_mut();
    };
    let base = alloc(layout);
    if base.is_null() {
        return base;
    }
    let p = base.add(align);
    (p as *mut u32).sub(2).write(total as u32);
    (p as *mut u32).sub(1).write(align as u32);
    p
}

#[no_mangle]
pub unsafe extern "C" fn wc_free(p: *mut u8) {
    use std::alloc::{dealloc, Layout};
    if p.is_null() {
        return;
    }
    let total = (p as *const u32).sub(2).read() as usize;
    let align = (p as *const u32).sub(1).read() as usize;
    dealloc(p.sub(align), Layout::from_size_align_unchecked(total, align));
}

// ─── miniquad's env functions (gl.js on the web) ────────────────────────

#[no_mangle]
pub extern "C" fn wasmcart_window_conf(width: i32, height: i32, fullscreen: bool) {
    let hi = host_info();
    if fullscreen && hi.preferred_width != 0 && hi.preferred_height != 0 {
        set_cart_size(hi.preferred_width as i32, hi.preferred_height as i32);
    } else {
        set_cart_size(width, height);
    }
}

#[no_mangle]
pub extern "C" fn setup_canvas_size(_high_dpi: bool) {}

#[no_mangle]
pub extern "C" fn run_animation_loop(_blocking: bool) {}

#[no_mangle]
pub extern "C" fn init_webgl(_version: i32) {}

#[no_mangle]
pub extern "C" fn canvas_width() -> i32 {
    info().width as i32
}

#[no_mangle]
pub extern "C" fn canvas_height() -> i32 {
    info().height as i32
}

#[no_mangle]
pub extern "C" fn dpi_scale() -> f32 {
    1.0
}

/// Seconds. gl.js returns wall time; a cart uses the host clock, which keeps
/// deterministic replays deterministic.
#[no_mangle]
pub extern "C" fn now() -> f64 {
    time().time_ms / 1000.0
}

fn log_cstr(msg: *const c_char) {
    if msg.is_null() {
        return;
    }
    let s = unsafe { CStr::from_ptr(msg) };
    wc_log(&s.to_string_lossy());
}

#[no_mangle]
pub extern "C" fn console_debug(msg: *const c_char) {
    log_cstr(msg)
}
#[no_mangle]
pub extern "C" fn console_log(msg: *const c_char) {
    log_cstr(msg)
}
#[no_mangle]
pub extern "C" fn console_info(msg: *const c_char) {
    log_cstr(msg)
}
#[no_mangle]
pub extern "C" fn console_warn(msg: *const c_char) {
    log_cstr(msg)
}
#[no_mangle]
pub extern "C" fn console_error(msg: *const c_char) {
    log_cstr(msg)
}

#[no_mangle]
pub extern "C" fn sapp_set_clipboard(_clipboard: *const i8, _len: usize) {}
#[no_mangle]
pub extern "C" fn sapp_set_cursor_grab(_grab: bool) {}
#[no_mangle]
pub extern "C" fn sapp_set_cursor(_cursor: *const u8, _len: usize) {}
#[no_mangle]
pub extern "C" fn sapp_is_elapsed_timer_supported() -> bool {
    false
}
#[no_mangle]
pub extern "C" fn sapp_set_fullscreen(_fullscreen: bool) {}
#[no_mangle]
pub extern "C" fn sapp_is_fullscreen() -> bool {
    false
}
#[no_mangle]
pub extern "C" fn sapp_schedule_update() {}

/// `request_new_screen_size`: a GL cart resizes by writing its new size into
/// wc_info_t; the host adopts it after the frame.
#[no_mangle]
pub extern "C" fn sapp_set_window_size(width: u32, height: u32) {
    set_cart_size(width as i32, height as i32);
    unsafe { resize(info().width as i32, info().height as i32) };
}

// ─── files: miniquad::fs::load_file reads cart assets ───────────────────

#[no_mangle]
pub extern "C" fn fs_load_file(ptr: *const i8, len: u32) -> u32 {
    let bytes = unsafe { core::slice::from_raw_parts(ptr as *const u8, len as usize) };
    let path = String::from_utf8_lossy(bytes);
    let path = path.trim_start_matches("./").trim_start_matches('/');
    let data = wc_asset_size(path).and_then(|n| {
        let mut buf = vec![0u8; n];
        wc_load_asset(path, &mut buf).map(|got| {
            buf.truncate(got);
            buf
        })
    });
    if data.is_none() {
        wc_log(&format!("wasmcart-macroquad: asset not found: {path}"));
    }
    let st = crate::global::state();
    let id = st.next_file;
    st.next_file += 1;
    st.files.insert(id, data);
    st.pending_files.push(id);
    id
}

#[no_mangle]
pub extern "C" fn fs_get_buffer_size(file_id: u32) -> i32 {
    let files = &mut crate::global::state().files;
    match files.get(&file_id) {
        Some(Some(v)) => v.len() as i32,
        _ => {
            // miniquad reports the failure and never takes the buffer.
            files.remove(&file_id);
            -1
        }
    }
}

#[no_mangle]
pub extern "C" fn fs_take_buffer(file_id: u32, ptr: *mut u8, max_size: u32) {
    if let Some(Some(v)) = crate::global::state().files.remove(&file_id) {
        let n = v.len().min(max_size as usize);
        unsafe { core::ptr::copy_nonoverlapping(v.as_ptr(), ptr, n) };
    }
}
