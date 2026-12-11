//! probe: OS-level micro-measurements with no tract code in them, to tell
//! "the engine is slower here" apart from "the platform is slower here".
//! Run the same binary source on two operating systems on the same board.
//! usage: probe

use std::hint::black_box;
use std::time::Instant;

fn secs(f: impl FnOnce()) -> f64 {
    let t = Instant::now();
    f();
    t.elapsed().as_secs_f64()
}

fn main() {
    // 1. Core clock: a dependent multiply-add chain cannot be vectorised or
    //    run out of order, so its time tracks the clock frequency directly.
    let n = 400_000_000u64;
    let mut x = 1u64;
    let t = secs(|| {
        for _ in 0..n {
            x = black_box(x).wrapping_mul(6364136223846793005).wrapping_add(1);
        }
    });
    black_box(x);
    println!("chain:    {:.3} ns per multiply-add step", t / n as f64 * 1e9);

    // 2. Arithmetic that stays inside the L1 cache.
    let a = vec![1.000001f32; 2048];
    let mut y = vec![0.5f32; 2048];
    let reps = 400_000;
    let t = secs(|| {
        for _ in 0..reps {
            for (yi, ai) in y.iter_mut().zip(a.iter()) {
                *yi = *yi * 0.999999 + *ai;
            }
            black_box(&mut y);
        }
    });
    println!("l1 f32:   {:.2} G elements per second", reps as f64 * 2048.0 / t / 1e9);

    // 3. Bulk memory: libc memcpy and memset over 32 MiB.
    let sz = 32 << 20;
    let src = vec![7u8; sz];
    let mut dst = vec![0u8; sz];
    let t = secs(|| {
        for _ in 0..20 {
            dst.copy_from_slice(black_box(&src));
            black_box(&mut dst);
        }
    });
    println!("memcpy:   {:.2} GiB per second", 20.0 * sz as f64 / t / (1u64 << 30) as f64);
    let t = secs(|| {
        for i in 0..20u8 {
            dst.fill(black_box(i));
            black_box(&mut dst);
        }
    });
    println!("memset:   {:.2} GiB per second", 20.0 * sz as f64 / t / (1u64 << 30) as f64);

    // 4. Allocator: get 16 MiB, touch every page, give it back.
    let sz = 16 << 20;
    let t = secs(|| {
        for _ in 0..200 {
            let mut v: Vec<u8> = Vec::with_capacity(sz);
            unsafe { v.set_len(sz) };
            let mut i = 0;
            while i < sz {
                v[i] = 1;
                i += 4096;
            }
            black_box(&v);
        }
    });
    println!("alloc:    {:.1} us to allocate, touch and free 16 MiB", t / 200.0 * 1e6);
    let t = secs(|| {
        for _ in 0..200 {
            black_box(vec![0u8; sz]);
        }
    });
    println!("calloc:   {:.1} us to allocate zeroed and free 16 MiB", t / 200.0 * 1e6);
    let t = secs(|| {
        for _ in 0..200 {
            black_box(vec![0.0f32; 150_528]);
        }
    });
    println!("small:    {:.2} us to allocate zeroed and free 600 KiB", t / 200.0 * 1e6);

    // 5. Address translation: random reads across 512 MiB.
    let words = (512usize << 20) / 8;
    let big = vec![1u64; words];
    let mut idx = 88172645463325252u64;
    let mut sum = 0u64;
    let reads = 20_000_000u64;
    let t = secs(|| {
        for _ in 0..reads {
            idx ^= idx << 13;
            idx ^= idx >> 7;
            idx ^= idx << 17;
            sum = sum.wrapping_add(big[(idx as usize) % words]);
        }
    });
    black_box(sum);
    println!("random:   {:.1} ns per read across 512 MiB", t / reads as f64 * 1e9);

    // 6. Clock read cost, since the benchmark reads it twice per inference.
    let t = secs(|| {
        for _ in 0..1_000_000 {
            black_box(Instant::now());
        }
    });
    println!("clock:    {:.1} ns per Instant::now()", t / 1e6 * 1e9);
}
