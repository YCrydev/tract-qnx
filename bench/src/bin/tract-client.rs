//! tract-client: asks /dev/tract for predictions, the way any other program
//! on the system would: open, write the input, read the answer.
//!
//! usage: tract-client [--dev /dev/tract] [--image img.ppm --labels l.txt]
//!                     [--floats N] [--iters N] [--fifo PRIO] [--hog N]
//!                     [--deadline US] [--period US]
//!                     [--hog-fifo PRIO --hog-duty ON_MS,PERIOD_MS]
//! --period sends one request every US microseconds, like a control loop.
//! --hog-fifo runs the background load at a real-time priority instead of the
//! default one, busy for ON_MS of every PERIOD_MS (default 8,10).

use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::time::Instant;
use std::time::Duration;
use tract_qnx_bench::{current_priority, load_ppm, pct, set_fifo, start_hogs, start_hogs_fifo, top_k};

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let (mut dev, mut image, mut labels) = ("/dev/tract".to_string(), None, None);
    let (mut floats, mut iters, mut fifo, mut hog, mut deadline) = (64usize, 1usize, None, 0usize, None);
    let (mut period, mut hog_fifo, mut duty) = (None, None, (8u64, 10u64));
    let mut it = std::env::args().skip(1);
    while let Some(k) = it.next() {
        let mut val = || it.next().unwrap_or_else(|| panic!("missing value for {k}"));
        match k.as_str() {
            "--dev" => dev = val(),
            "--image" => image = Some(val()),
            "--labels" => labels = Some(val()),
            "--floats" => floats = val().parse()?,
            "--iters" => iters = val().parse()?,
            "--fifo" => fifo = Some(val().parse::<i32>()?),
            "--hog" => hog = val().parse()?,
            "--deadline" => deadline = Some(val().parse::<f64>()?),
            "--period" => period = Some(Duration::from_micros(val().parse()?)),
            "--hog-fifo" => hog_fifo = Some(val().parse::<i32>()?),
            "--hog-duty" => {
                let v = val();
                let (a, b) = v.split_once(',').expect("--hog-duty ON_MS,PERIOD_MS");
                duty = (a.parse()?, b.parse()?);
            }
            other => panic!("unknown argument {other}"),
        }
    }

    let input: Vec<f32> = match &image {
        Some(p) => load_ppm(p)?.to_plain_array_view::<f32>()?.iter().copied().collect(),
        None => (0..floats).map(|i| (i % 17) as f32 / 17.0).collect(),
    };
    let bytes = unsafe { std::slice::from_raw_parts(input.as_ptr() as *const u8, input.len() * 4) };

    // Open before the load starts, so a starved server cannot stall the open.
    let mut f = OpenOptions::new().read(true).write(true).open(&dev)?;
    // Start the load first: threads inherit their creator's scheduling, and the
    // load must not get the client's real-time priority.
    match hog_fifo {
        Some(p) => start_hogs_fifo(hog, p, duty.0, duty.1),
        None => start_hogs(hog),
    }
    if let Some(p) = fifo {
        set_fifo(p)?;
    }
    match hog_fifo {
        Some(p) => println!(
            "client:  priority {}, {hog} busy threads at SCHED_FIFO {p}, busy {} ms of every {} ms",
            current_priority(), duty.0, duty.1
        ),
        None => println!("client:  priority {}, {hog} busy threads in the background", current_priority()),
    }
    let mut out = vec![0u8; 1 << 16];
    let mut ns = Vec::with_capacity(iters);
    let mut n = 0;
    let start = Instant::now();
    for i in 0..iters {
        if let Some(p) = period {
            // Fixed schedule: request i is due at start + i * period.
            let due = p * i as u32;
            let now = start.elapsed();
            if due > now {
                std::thread::sleep(due - now);
            }
        }
        let t = Instant::now();
        f.write_all(bytes)?;
        n = f.read(&mut out)?;
        ns.push(t.elapsed().as_nanos() as u64);
    }
    let total = start.elapsed().as_secs_f64();
    let scores: Vec<f32> = out[..n].chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect();

    if image.is_some() {
        let names: Vec<String> = match &labels {
            Some(p) => std::fs::read_to_string(p)?.lines().map(str::to_string).collect(),
            None => vec![],
        };
        println!("answer from {dev}:");
        for (i, p) in top_k(&scores, 5) {
            println!("  {:5.1}%  [{i}] {}", p * 100.0, names.get(i).map(String::as_str).unwrap_or("?"));
        }
    } else {
        println!("answer from {dev}: {} floats, first {:?}", scores.len(), &scores[..scores.len().min(4)]);
    }
    if iters > 1 {
        let mut s = ns.clone();
        s.sort_unstable();
        let us = |v: u64| v as f64 / 1000.0;
        println!(
            "round trip over {iters} requests (us): p50 {:.2}  p99 {:.2}  p99.9 {:.2}  max {:.2}",
            us(pct(&s, 50.0)), us(pct(&s, 99.0)), us(pct(&s, 99.9)), us(*s.last().unwrap())
        );
        println!("requests: {iters} in {total:.2} s ({:.0} per second)", iters as f64 / total);
        if let Some(d) = deadline {
            let late = ns.iter().filter(|v| **v as f64 / 1000.0 > d).count();
            println!("deadline: {d} us, missed {late} of {iters} ({:.2}%)", 100.0 * late as f64 / iters as f64);
        }
    }
    Ok(())
}
