//! Shared pieces of the tract-qnx programs: the built-in model, picture
//! loading, and the real-time helpers.

use tract_onnx::prelude::*;
use tract_onnx::tract_core::internal::bail;

/// Built-in model so the benchmark runs with no files on the target:
/// a 3-layer MLP (64 -> 256 -> 256 -> 16) with ReLU, the size of a small
/// control policy.
pub fn synthetic_model() -> TractResult<TypedModel> {
    let dims = [64usize, 256, 256, 16];
    let mut model = TypedModel::default();
    let mut wire = model.add_source("input", f32::fact([1, dims[0]]))?;
    for (i, w) in dims.windows(2).enumerate() {
        let (n_in, n_out) = (w[0], w[1]);
        // Deterministic pseudo-random weights: same model on every host.
        let mut seed = 0x9E3779B9u32.wrapping_mul(i as u32 + 1);
        let data: Vec<f32> = (0..n_in * n_out)
            .map(|_| {
                seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                ((seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5) * 0.2
            })
            .collect();
        let weights = tract_ndarray::Array2::from_shape_vec((n_in, n_out), data)?.into_tensor();
        let k = model.add_const(format!("w{i}"), weights)?;
        wire = model.wire_node(
            format!("fc{i}"),
            tract_onnx::tract_core::ops::einsum::EinSum::new("ab,bc->ac".parse()?, f32::datum_type()),
            &[wire, k],
        )?[0];
        if i + 2 < dims.len() {
            let zero = model.add_const(format!("zero{i}"), tensor2(&[[0f32]]))?;
            wire = model.wire_node(
                format!("relu{i}"),
                tract_onnx::tract_core::ops::math::max(),
                &[wire, zero],
            )?[0];
        }
    }
    model.select_output_outlets(&[wire])?;
    Ok(model)
}

/// Read a binary PPM (P6, 8-bit) and turn it into a normalised NCHW f32
/// tensor, the input format of the ImageNet classifiers in the ONNX model zoo.
pub fn load_ppm(path: &str) -> TractResult<Tensor> {
    let bytes = std::fs::read(path)?;
    let mut pos = 0usize;
    let mut token = || -> TractResult<String> {
        while pos < bytes.len() && bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        let start = pos;
        while pos < bytes.len() && !bytes[pos].is_ascii_whitespace() {
            pos += 1;
        }
        Ok(String::from_utf8(bytes[start..pos].to_vec())?)
    };
    let magic = token()?;
    let (w, h, max): (usize, usize, usize) = (token()?.parse()?, token()?.parse()?, token()?.parse()?);
    if magic != "P6" || max != 255 {
        bail!("{path}: need a binary 8-bit PPM (P6, maxval 255)");
    }
    let px = &bytes[pos + 1..];
    if px.len() < w * h * 3 {
        bail!("{path}: truncated image data");
    }
    let (mean, std) = ([0.485f32, 0.456, 0.406], [0.229f32, 0.224, 0.225]);
    let t = tract_ndarray::Array4::from_shape_fn((1, 3, h, w), |(_, c, y, x)| {
        (px[(y * w + x) * 3 + c] as f32 / 255.0 - mean[c]) / std[c]
    });
    Ok(t.into_tensor())
}

/// Lock all memory so page faults cannot land inside the timed loop.
pub fn lock_memory() -> Result<(), std::io::Error> {
    if unsafe { libc::mlockall(libc::MCL_CURRENT | libc::MCL_FUTURE) } != 0 {
        return Err(std::io::Error::last_os_error());
    }
    Ok(())
}

/// Switch the benchmark thread to fixed-priority FIFO scheduling.
pub fn set_fifo(prio: i32) -> Result<(), std::io::Error> {
    let mut p: libc::sched_param = unsafe { std::mem::zeroed() };
    p.sched_priority = prio;
    // pthread_setschedparam returns the error number rather than setting errno.
    let rc = unsafe { libc::pthread_setschedparam(libc::pthread_self(), libc::SCHED_FIFO, &p) };
    if rc != 0 {
        return Err(std::io::Error::from_raw_os_error(rc));
    }
    Ok(())
}

pub fn pct(sorted: &[u64], p: f64) -> u64 {
    let idx = ((sorted.len() as f64 - 1.0) * p / 100.0).round() as usize;
    sorted[idx]
}


/// Scheduling priority of the calling thread.
pub fn current_priority() -> i32 {
    let mut policy = 0;
    let mut p: libc::sched_param = unsafe { std::mem::zeroed() };
    unsafe { libc::pthread_getschedparam(libc::pthread_self(), &mut policy, &mut p) };
    p.sched_priority
}

/// Start `n` busy threads. Call before `set_fifo` so they keep the default priority.
pub fn start_hogs(n: usize) {
    for _ in 0..n {
        std::thread::spawn(|| {
            let mut x = 1u64;
            loop {
                x = std::hint::black_box(x.wrapping_mul(6364136223846793005).wrapping_add(1));
            }
        });
    }
}

/// Background load at a real-time priority: `n` threads at SCHED_FIFO `prio`,
/// each busy for `on_ms` out of every `period_ms`, all in step with each other.
/// With a priority between a server's own and its client's, this is the load
/// that makes priority inversion visible.
pub fn start_hogs_fifo(n: usize, prio: i32, on_ms: u64, period_ms: u64) {
    let t0 = std::time::Instant::now();
    for _ in 0..n {
        std::thread::spawn(move || {
            let _ = set_fifo(prio);
            let (on, period) = (on_ms as u128 * 1_000_000, period_ms as u128 * 1_000_000);
            let mut x = 1u64;
            loop {
                let phase = t0.elapsed().as_nanos() % period;
                if phase < on {
                    for _ in 0..2000 {
                        x = std::hint::black_box(x.wrapping_mul(6364136223846793005).wrapping_add(1));
                    }
                } else {
                    std::thread::sleep(std::time::Duration::from_nanos((period - phase) as u64));
                }
            }
        });
    }
}

/// Softmax, then the `k` best classes as (index, probability).
pub fn top_k(scores: &[f32], k: usize) -> Vec<(usize, f32)> {
    let top = scores.iter().cloned().fold(f32::MIN, f32::max);
    let sum: f32 = scores.iter().map(|v| (v - top).exp()).sum();
    let mut ranked: Vec<(usize, f32)> = scores.iter().enumerate().map(|(i, v)| (i, (v - top).exp() / sum)).collect();
    ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
    ranked.truncate(k);
    ranked
}
