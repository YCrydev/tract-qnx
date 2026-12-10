//! balance: a closed control loop that asks /dev/tract for every command.
//!
//! A simulated cart with a short pole runs in real time on a high-priority
//! thread. The controller thread reads the state, sends it to the policy
//! network behind /dev/tract, and applies the force that comes back. If the
//! answers arrive late, the pole falls.
//!
//! usage: balance [--dev /dev/tract] [--seconds S] [--fifo PRIO] [--hog N] [--csv]

use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering::Relaxed};
use std::sync::Arc;
use std::time::{Duration, Instant};
use tract_qnx_bench::{current_priority, pct, set_fifo, start_hogs};

// Plant: cart 0.5 kg, pole 0.05 kg, pole half-length 15 mm (a 3 cm pole).
// The same model as tools/train-balance-policy.py.
const G: f64 = 9.81;
const MC: f64 = 0.5;
const MP: f64 = 0.05;
const L: f64 = 0.015;

fn deriv(s: [f64; 4], u: f64) -> [f64; 4] {
    let (st, ct) = s[2].sin_cos();
    let tmp = (u + MP * L * s[3] * s[3] * st) / (MC + MP);
    let thdd = (G * st - ct * tmp) / (L * (4.0 / 3.0 - MP * ct * ct / (MC + MP)));
    [s[1], tmp - MP * L * thdd * ct / (MC + MP), s[3], thdd]
}

#[derive(Default)]
struct Shared {
    state: [AtomicU32; 4], // f32 bits: x, x', theta, theta'
    force: AtomicU32,      // f32 bits, written by the controller
    done: AtomicBool,
}

struct Log {
    rows: Vec<(f32, f32, f32, f32)>, // ms, x, theta, force
    fell_at: Option<f64>,
    max_tilt: f64,
}

/// Runs the pole in real time until `seconds` have passed or it has fallen over.
fn plant(sh: Arc<Shared>, seconds: f64) -> Log {
    let _ = set_fifo(60); // above everything else: physics does not wait
    let mut s = [0.0, 0.0, 0.02, 0.0f64];
    let mut log = Log { rows: Vec::with_capacity(4096), fell_at: None, max_tilt: 0.0 };
    let (mut seed, mut sim_t, mut next_row) = (12345u32, 0.0f64, 0.0f64);
    let start = Instant::now();
    const H: f64 = 0.00025;
    loop {
        let now = start.elapsed().as_secs_f64();
        let u = f32::from_bits(sh.force.load(Relaxed)) as f64;
        while sim_t < now {
            // A 1 ms shove on the cart every second, alternating direction, plus small noise.
            let phase = sim_t % 1.0;
            let kick = if (0.5..0.501).contains(&phase) { if (sim_t as u64) % 2 == 1 { 0.6 } else { -0.6 } } else { 0.0 };
            seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
            let noise = ((seed >> 8) as f64 / (1u32 << 24) as f64 - 0.5) * 0.17;
            let d = deriv(s, u + kick + noise);
            for i in 0..4 {
                s[i] += H * d[i];
            }
            sim_t += H;
            if log.fell_at.is_none() {
                log.max_tilt = log.max_tilt.max(s[2].abs());
                if s[2].abs() > 0.8 || s[0].abs() > 1.0 {
                    log.fell_at = Some(sim_t);
                }
            }
        }
        for i in 0..4 {
            sh.state[i].store((s[i] as f32).to_bits(), Relaxed);
        }
        if sim_t >= next_row {
            log.rows.push(((sim_t * 1e3) as f32, s[0] as f32, s[2] as f32, u as f32));
            next_row += 0.005;
        }
        if sim_t >= seconds || s[2].abs() > 1.5 || s[0].abs() > 1.2 {
            sh.done.store(true, Relaxed);
            return log;
        }
        std::thread::sleep(Duration::from_micros(1000).saturating_sub(start.elapsed() - Duration::from_secs_f64(now)));
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (mut dev, mut seconds, mut fifo, mut hog, mut csv) = ("/dev/tract".to_string(), 10.0f64, None, 0usize, false);
    let mut it = std::env::args().skip(1);
    while let Some(k) = it.next() {
        let mut val = || it.next().unwrap_or_else(|| panic!("missing value for {k}"));
        match k.as_str() {
            "--dev" => dev = val(),
            "--seconds" => seconds = val().parse()?,
            "--fifo" => fifo = Some(val().parse::<i32>()?),
            "--hog" => hog = val().parse()?,
            "--csv" => csv = true,
            other => panic!("unknown argument {other}"),
        }
    }
    let mut f = OpenOptions::new().read(true).write(true).open(&dev)?;
    start_hogs(hog);
    let sh = Arc::new(Shared::default());
    let plant_thread = {
        let sh = sh.clone();
        std::thread::spawn(move || plant(sh, seconds))
    };
    if let Some(p) = fifo {
        set_fifo(p)?;
    }
    println!("controller: priority {}, {hog} busy threads in the background", current_priority());

    let (mut ns, mut out) = (Vec::with_capacity(1 << 16), [0u8; 4]);
    while !sh.done.load(Relaxed) {
        let t = Instant::now();
        let state: [f32; 4] = std::array::from_fn(|i| f32::from_bits(sh.state[i].load(Relaxed)));
        let bytes = unsafe { std::slice::from_raw_parts(state.as_ptr() as *const u8, 16) };
        f.write_all(bytes)?;
        f.read_exact(&mut out)?;
        sh.force.store(u32::from_le_bytes(out), Relaxed);
        ns.push(t.elapsed().as_nanos() as u64);
        std::thread::sleep(Duration::from_micros(1000).saturating_sub(t.elapsed())); // aim for 1,000 commands a second
    }
    let log = plant_thread.join().unwrap();
    let ran = log.rows.last().map(|r| r.0 as f64 / 1e3).unwrap_or(0.0);
    ns.sort_unstable();
    let us = |v: u64| v as f64 / 1000.0;
    println!(
        "commands:   {} in {:.2} s ({:.0} per second)",
        ns.len(), ran, ns.len() as f64 / ran
    );
    println!(
        "answer time (us): p50 {:.1}  p99 {:.1}  max {:.1}",
        us(pct(&ns, 50.0)), us(pct(&ns, 99.0)), us(*ns.last().unwrap())
    );
    match log.fell_at {
        Some(t) => println!("result:     FELL after {t:.2} s"),
        None => println!("result:     BALANCED for {seconds:.0} s, largest tilt {:.1} degrees", log.max_tilt.to_degrees()),
    }
    if csv {
        println!("CSV_BEGIN ms,x,theta,force");
        for (t, x, th, u) in &log.rows {
            println!("{t:.0},{x:.4},{th:.4},{u:.2}");
        }
        println!("CSV_END");
    }
    Ok(())
}
