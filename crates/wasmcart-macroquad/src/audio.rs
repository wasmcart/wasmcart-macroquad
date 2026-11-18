//! quad-snd's web backend calls `audio_*` functions that audio.js provides
//! with Web Audio. Here they drive a software mixer that fills the wasmcart
//! audio ring each frame. Same semantics as audio.js: a sound key names
//! decoded data, a playback key names one playing instance, and setting a
//! sound's volume or stopping it applies to all of its playing instances.

use std::collections::HashMap;
use std::sync::Arc;

use crate::cart::{audio, audio_cursor, info, time};
use crate::global::state;

struct Playback {
    key: u32,
    sound: u32,
    data: Arc<[f32]>,
    /// Position in stereo frames.
    pos: usize,
    looped: bool,
    volume: f32,
}

#[derive(Default)]
struct Mixer {
    sounds: HashMap<u32, Arc<[f32]>>,
    playing: Vec<Playback>,
    next_sound: u32,
    next_playback: u32,
    /// Stereo frames written since the first frame.
    emitted: u64,
    start_ms: Option<f64>,
}

static mut MIXER: Option<Mixer> = None;

fn mixer() -> &'static mut Mixer {
    // SAFETY: single threaded, see global.rs.
    unsafe { (*core::ptr::addr_of_mut!(MIXER)).get_or_insert_with(Mixer::default) }
}

#[no_mangle]
pub extern "C" fn audio_init() {
    let _ = mixer();
}

#[no_mangle]
pub extern "C" fn audio_add_buffer(content: *const u8, content_len: u32) -> u32 {
    let bytes = unsafe { core::slice::from_raw_parts(content, content_len as usize) };
    let m = mixer();
    m.next_sound += 1;
    let key = m.next_sound;
    let data: Arc<[f32]> = match crate::decode::decode(bytes, state().sample_rate) {
        Ok(v) => v.into(),
        Err(e) => {
            // audio.js leaves a failed decode unloaded, and macroquad's
            // load_sound then waits forever. An empty sound is kinder.
            wasmcart::wc_log(&format!("wasmcart-macroquad: cannot decode sound: {e}"));
            Arc::from(Vec::new())
        }
    };
    m.sounds.insert(key, data);
    key
}

#[no_mangle]
pub extern "C" fn audio_source_is_loaded(sound_key: u32) -> bool {
    mixer().sounds.contains_key(&sound_key)
}

#[no_mangle]
pub extern "C" fn audio_play_buffer(sound_key: u32, volume: f32, repeat: bool) -> u32 {
    let m = mixer();
    m.next_playback += 1;
    let key = m.next_playback;
    if let Some(data) = m.sounds.get(&sound_key) {
        m.playing.push(Playback {
            key,
            sound: sound_key,
            data: data.clone(),
            pos: 0,
            looped: repeat,
            volume,
        });
    }
    key
}

#[no_mangle]
pub extern "C" fn audio_source_set_volume(sound_key: u32, volume: f32) {
    for p in mixer().playing.iter_mut().filter(|p| p.sound == sound_key) {
        p.volume = volume;
    }
}

#[no_mangle]
pub extern "C" fn audio_source_stop(sound_key: u32) {
    mixer().playing.retain(|p| p.sound != sound_key);
}

#[no_mangle]
pub extern "C" fn audio_source_delete(sound_key: u32) {
    let m = mixer();
    m.playing.retain(|p| p.sound != sound_key);
    m.sounds.remove(&sound_key);
}

#[no_mangle]
pub extern "C" fn audio_playback_stop(playback_key: u32) {
    mixer().playing.retain(|p| p.key != playback_key);
}

#[no_mangle]
pub extern "C" fn audio_playback_set_volume(playback_key: u32, volume: f32) {
    if let Some(p) = mixer().playing.iter_mut().find(|p| p.key == playback_key) {
        p.volume = volume;
    }
}

/// Write this frame's share of audio into the ring: as many stereo frames as
/// the host clock says have elapsed, so the stream neither drifts nor gaps.
pub fn mix() {
    let m = mixer();
    let t = time().time_ms;
    let start = *m.start_ms.get_or_insert(t);
    let rate = state().sample_rate as f64;
    let target = ((t - start).max(0.0) * rate / 1000.0) as u64;
    let cap = info().audio_cap as usize;
    if cap == 0 {
        return;
    }
    let mut n = target.saturating_sub(m.emitted) as usize;
    if n >= cap {
        // A stall longer than the ring: skip ahead rather than queue it up.
        m.emitted = target - (cap as u64 - 1);
        n = cap - 1;
    }
    if n == 0 {
        return;
    }
    let ring = audio();
    let cursor = audio_cursor();
    let mut w = *cursor as usize % cap;
    for _ in 0..n {
        let (mut l, mut r) = (0.0f32, 0.0f32);
        for p in m.playing.iter_mut() {
            let frames = p.data.len() / 2;
            if p.pos >= frames {
                if p.looped && frames > 0 {
                    p.pos = 0;
                } else {
                    continue;
                }
            }
            l += p.data[p.pos * 2] * p.volume;
            r += p.data[p.pos * 2 + 1] * p.volume;
            p.pos += 1;
        }
        ring[w * 2] = l.clamp(-1.0, 1.0);
        ring[w * 2 + 1] = r.clamp(-1.0, 1.0);
        w = (w + 1) % cap;
    }
    *cursor = w as u32;
    m.emitted += n as u64;
    m.playing
        .retain(|p| p.looped || p.pos < p.data.len() / 2);
}
