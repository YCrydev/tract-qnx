//! Latency and jitter benchmark for tract inference.
//!
//! Runs one model in a tight loop, records every iteration with a monotonic
//! clock, and reports the tail of the distribution. On a real-time OS the
//! interesting numbers are the worst case and the spread, not the mean.
//!
//! usage: tract-qnx-bench [--model m.onnx] [--iters N] [--warmup N]
//!                        [--fifo PRIO] [--mlock] [--csv out.csv | --csv -]
//!                        [--image img.ppm] [--labels labels.txt]
//!                        [--hog N] [--deadline US] [--threads N]
//!
//! --hog N starts N busy threads at the default priority, to load the CPUs.
//! --deadline US counts the runs that took longer than US microseconds.
//! --threads N lets tract split its matrix multiplies over N threads. Needs a
//! build with `--features multithread`.
//!
//! With --image (a 224x224 binary PPM) the model is treated as an ImageNet
//! classifier: the picture is the input and the top-5 classes are printed.

use std::time::Instant;
use tract_onnx::prelude::*;
use tract_qnx_bench::{load_ppm, lock_memory, pct, set_fifo, synthetic_model};

struct Args {
    model: Option<String>,
    iters: usize,
    warmup: usize,
    fifo: Option<i32>,
    mlock: bool,
    csv: Option<String>,
    image: Option<String>,
    labels: Option<String>,
    hog: usize,
    deadline_us: Option<f64>,
    threads: usize,
}

fn parse_args() -> Args {
    let mut a = Args { model: None, iters: 10_000, warmup: 500, fifo: None, mlock: false, csv: None, image: None, labels: None, hog: 0, deadline_us: None, threads: 1 };
    let mut it = std::env::args().skip(1);
    while let Some(k) = it.next() {
        let mut val = || it.next().unwrap_or_else(|| panic!("missing value for {k}"));
        match k.as_str() {
            "--model" => a.model = Some(val()),
            "--iters" => a.iters = val().parse().expect("--iters N"),
            "--warmup" => a.warmup = val().parse().expect("--warmup N"),
            "--fifo" => a.fifo = Some(val().parse().expect("--fifo PRIO")),
            "--csv" => a.csv = Some(val()),
            "--image" => a.image = Some(val()),
            "--labels" => a.labels = Some(val()),
            "--hog" => a.hog = val().parse().expect("--hog N"),
            "--deadline" => a.deadline_us = Some(val().parse().expect("--deadline US")),
            "--threads" => a.threads = val().parse().expect("--threads N"),
            "--mlock" => a.mlock = true,
            other => panic!("unknown argument {other}"),
        }
    }
    a
}

fn main() -> TractResult<()> {
    let args = parse_args();

    let image = args.image.as_deref().map(load_ppm).transpose()?;
    let (name, model) = match &args.model {
        Some(path) => {
            let mut m = tract_onnx::onnx().model_for_path(path)?;
            if let Some(t) = &image {
                // Model zoo files often leave the batch size symbolic; pin it.
                m = m.with_input_fact(0, f32::fact(t.shape()).into())?;
            }
            (path.clone(), m.into_typed()?)
        }
        None => ("synthetic-mlp-64x256x256x16".to_string(), synthetic_model()?),
    };
    let model = model.into_optimized()?;
    let input_fact = model.input_fact(0)?.clone();
    let shape = input_fact.shape.as_concrete().expect("model input shape must be fully known").to_vec();
    let n_nodes = model.nodes().len();
    let plan = model.into_runnable()?;

    let input = match image {
        Some(t) => t,
        None => {
            let n: usize = shape.iter().product();
            let data: Vec<f32> = (0..n).map(|i| (i % 17) as f32 / 17.0).collect();
            Tensor::from_shape(&shape, &data)?.cast_to_dt(input_fact.datum_type)?.into_owned()
        }
    };

    if let Some(img) = &args.image {
        let out = plan.run(tvec!(input.clone().into()))?;
        let scores: Vec<f32> = out[0].to_plain_array_view::<f32>()?.iter().copied().collect();
        let top = scores.iter().cloned().fold(f32::MIN, f32::max);
        let sum: f32 = scores.iter().map(|v| (v - top).exp()).sum();
        let mut ranked: Vec<(usize, f32)> =
            scores.iter().enumerate().map(|(i, v)| (i, (v - top).exp() / sum)).collect();
        ranked.sort_by(|a, b| b.1.total_cmp(&a.1));
        let labels: Vec<String> = match &args.labels {
            Some(p) => std::fs::read_to_string(p)?.lines().map(str::to_string).collect(),
            None => vec![],
        };
        println!("image:   {img}");
        println!("top-5:");
        for (i, p) in ranked.iter().take(5) {
            let label = labels.get(*i).map(String::as_str).unwrap_or("?");
            println!("  {:5.1}%  [{i}] {label}", p * 100.0);
        }
    }

    if args.mlock {
        match lock_memory() {
            Ok(()) => println!("mlockall: ok"),
            Err(e) => println!("mlockall: FAILED ({e})"),
        }
    }
    // Background load, started before the scheduling change below so the
    // hogs keep the default priority.
    tract_qnx_bench::start_hogs(args.hog);
    if args.hog > 0 {
        println!("load:    {} busy threads at default priority", args.hog);
    }
    if let Some(prio) = args.fifo {
        match set_fifo(prio) {
            Ok(()) => println!("sched: SCHED_FIFO priority {prio}"),
            Err(e) => println!("sched: SCHED_FIFO FAILED ({e}), running with default policy"),
        }
    }

    // Started after the scheduling change above: new threads inherit the
    // priority of the thread that creates them.
    if args.threads > 1 {
        #[cfg(feature = "multithread")]
        {
            use tract_linalg::multithread::{set_default_executor, Executor};
            set_default_executor(Executor::multithread(args.threads));
            println!("threads: {} for matrix multiplies", args.threads);
        }
        #[cfg(not(feature = "multithread"))]
        panic!("--threads needs a build with --features multithread");
    }

    for _ in 0..args.warmup {
        plan.run(tvec!(input.clone().into()))?;
    }

    let mut ns = Vec::with_capacity(args.iters);
    for _ in 0..args.iters {
        let t = Instant::now();
        let out = plan.run(tvec!(input.clone().into()))?;
        ns.push(t.elapsed().as_nanos() as u64);
        std::hint::black_box(out);
    }

    if let Some(path) = &args.csv {
        let mut s = String::from("iter,latency_ns\n");
        for (i, v) in ns.iter().enumerate() {
            s.push_str(&format!("{i},{v}\n"));
        }
        if path == "-" {
            // No file system on the target (e.g. a bare QEMU image): dump to stdout.
            println!("CSV_BEGIN\n{s}CSV_END");
        } else {
            std::fs::write(path, s)?;
        }
    }

    if let Some(d) = args.deadline_us {
        let late = ns.iter().filter(|v| **v as f64 / 1000.0 > d).count();
        println!("deadline: {d} us, missed {late} of {} ({:.2}%)", ns.len(), 100.0 * late as f64 / ns.len() as f64);
    }

    let mut sorted = ns.clone();
    sorted.sort_unstable();
    let mean = ns.iter().sum::<u64>() as f64 / ns.len() as f64;
    let var = ns.iter().map(|v| (*v as f64 - mean).powi(2)).sum::<f64>() / ns.len() as f64;
    let us = |v: u64| v as f64 / 1000.0;

    println!("os:      {} {}", std::env::consts::OS, std::env::consts::ARCH);
    println!("model:   {name} ({n_nodes} nodes after optimisation), input {shape:?}");
    println!("iters:   {} (after {} warmup)", args.iters, args.warmup);
    println!("latency (us):");
    println!("  min    {:>10.2}", us(sorted[0]));
    println!("  p50    {:>10.2}", us(pct(&sorted, 50.0)));
    println!("  p99    {:>10.2}", us(pct(&sorted, 99.0)));
    println!("  p99.9  {:>10.2}", us(pct(&sorted, 99.9)));
    println!("  max    {:>10.2}", us(*sorted.last().unwrap()));
    println!("  mean   {:>10.2}", mean / 1000.0);
    println!("jitter (us):");
    println!("  stddev {:>10.2}", var.sqrt() / 1000.0);
    println!("  max-min{:>10.2}", us(sorted.last().unwrap() - sorted[0]));
    Ok(())
}
