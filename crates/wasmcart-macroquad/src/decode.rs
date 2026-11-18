//! Sound file decoding for the mixer: WAV (PCM 8/16/24/32-bit and float) and,
//! with the `ogg` feature, Ogg Vorbis. Output is interleaved stereo f32 at
//! the mixer's rate. On the web the browser's decodeAudioData does this.

/// Decode `bytes` to interleaved stereo f32 at `rate` Hz.
pub fn decode(bytes: &[u8], rate: u32) -> Result<Vec<f32>, String> {
    let (src_rate, stereo) = if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WAVE" {
        wav(bytes)?
    } else if bytes.len() >= 4 && &bytes[0..4] == b"OggS" {
        ogg(bytes)?
    } else {
        return Err("unrecognised sound format (expected WAV or Ogg Vorbis)".into());
    };
    Ok(resample(&stereo, src_rate, rate))
}

fn le16(b: &[u8], at: usize) -> u16 {
    u16::from_le_bytes([b[at], b[at + 1]])
}
fn le32(b: &[u8], at: usize) -> u32 {
    u32::from_le_bytes([b[at], b[at + 1], b[at + 2], b[at + 3]])
}

fn wav(b: &[u8]) -> Result<(u32, Vec<f32>), String> {
    let mut pos = 12;
    let mut fmt: Option<(u16, u16, u32, u16)> = None;
    while pos + 8 <= b.len() {
        let id = &b[pos..pos + 4];
        let len = le32(b, pos + 4) as usize;
        let body = pos + 8;
        let end = body.saturating_add(len).min(b.len());
        if id == b"fmt " && len >= 16 {
            let mut format = le16(b, body);
            if format == 0xFFFE && len >= 26 {
                // WAVE_FORMAT_EXTENSIBLE: the real format is the subformat GUID's first word.
                format = le16(b, body + 24);
            }
            fmt = Some((format, le16(b, body + 2), le32(b, body + 4), le16(b, body + 14)));
        } else if id == b"data" {
            let (format, channels, rate, bits) = fmt.ok_or("WAV data before fmt chunk")?;
            if channels == 0 {
                return Err("WAV with zero channels".into());
            }
            let data = &b[body..end];
            let width = (bits as usize).div_ceil(8);
            let frame = width * channels as usize;
            if frame == 0 {
                return Err("WAV with zero-width samples".into());
            }
            let sample = |s: &[u8]| -> Result<f32, String> {
                Ok(match (format, bits) {
                    (1, 8) => (s[0] as f32 - 128.0) / 128.0,
                    (1, 16) => i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0,
                    (1, 24) => (i32::from_le_bytes([0, s[0], s[1], s[2]]) >> 8) as f32 / 8_388_608.0,
                    (1, 32) => i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f32 / 2_147_483_648.0,
                    (3, 32) => f32::from_le_bytes([s[0], s[1], s[2], s[3]]),
                    _ => return Err(format!("unsupported WAV encoding (format {format}, {bits} bits)")),
                })
            };
            let mut out = Vec::with_capacity(data.len() / frame * 2);
            for f in data.chunks_exact(frame) {
                let l = sample(&f[0..width])?;
                let r = if channels > 1 { sample(&f[width..2 * width])? } else { l };
                out.push(l);
                out.push(r);
            }
            return Ok((rate, out));
        }
        pos = body + len + (len & 1);
    }
    Err("WAV without a data chunk".into())
}

#[cfg(feature = "ogg")]
fn ogg(b: &[u8]) -> Result<(u32, Vec<f32>), String> {
    use lewton::inside_ogg::OggStreamReader;
    let mut r = OggStreamReader::new(std::io::Cursor::new(b)).map_err(|e| format!("ogg: {e}"))?;
    let channels = r.ident_hdr.audio_channels as usize;
    let rate = r.ident_hdr.audio_sample_rate;
    let mut out = Vec::new();
    while let Some(pck) = r.read_dec_packet_itl().map_err(|e| format!("ogg: {e}"))? {
        for f in pck.chunks_exact(channels.max(1)) {
            let l = f[0] as f32 / 32768.0;
            let rr = if channels > 1 { f[1] as f32 / 32768.0 } else { l };
            out.push(l);
            out.push(rr);
        }
    }
    Ok((rate, out))
}

#[cfg(not(feature = "ogg"))]
fn ogg(_b: &[u8]) -> Result<(u32, Vec<f32>), String> {
    Err("Ogg Vorbis needs the `ogg` feature of wasmcart-macroquad".into())
}

/// Linear-interpolation resample of interleaved stereo.
fn resample(src: &[f32], from: u32, to: u32) -> Vec<f32> {
    if from == to || from == 0 || src.len() < 4 {
        return src.to_vec();
    }
    let frames = src.len() / 2;
    let out_frames = (frames as u64 * to as u64 / from as u64) as usize;
    let step = from as f64 / to as f64;
    let mut out = Vec::with_capacity(out_frames * 2);
    for i in 0..out_frames {
        let p = i as f64 * step;
        let i0 = (p as usize).min(frames - 1);
        let i1 = (i0 + 1).min(frames - 1);
        let t = (p - i0 as f64) as f32;
        for c in 0..2 {
            let a = src[i0 * 2 + c];
            let b = src[i1 * 2 + c];
            out.push(a + (b - a) * t);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn wav16(rate: u32, channels: u16, samples: &[i16]) -> Vec<u8> {
        let data_len = samples.len() * 2;
        let mut v = Vec::new();
        v.extend_from_slice(b"RIFF");
        v.extend_from_slice(&(36 + data_len as u32).to_le_bytes());
        v.extend_from_slice(b"WAVEfmt ");
        v.extend_from_slice(&16u32.to_le_bytes());
        v.extend_from_slice(&1u16.to_le_bytes());
        v.extend_from_slice(&channels.to_le_bytes());
        v.extend_from_slice(&rate.to_le_bytes());
        v.extend_from_slice(&(rate * channels as u32 * 2).to_le_bytes());
        v.extend_from_slice(&(channels * 2).to_le_bytes());
        v.extend_from_slice(&16u16.to_le_bytes());
        v.extend_from_slice(b"data");
        v.extend_from_slice(&(data_len as u32).to_le_bytes());
        for s in samples {
            v.extend_from_slice(&s.to_le_bytes());
        }
        v
    }

    #[test]
    fn mono_wav_becomes_stereo() {
        let out = decode(&wav16(48000, 1, &[16384, -16384]), 48000).unwrap();
        assert_eq!(out, vec![0.5, 0.5, -0.5, -0.5]);
    }

    #[test]
    fn resample_doubles_length() {
        let out = decode(&wav16(24000, 2, &[0, 0, 32767, 32767, 0, 0, 0, 0]), 48000).unwrap();
        assert_eq!(out.len(), 16);
    }

    #[test]
    fn garbage_is_an_error() {
        assert!(decode(b"not a sound file", 48000).is_err());
    }
}
