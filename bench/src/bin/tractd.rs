//! tractd: serves a tract model as /dev/tract on QNX.
//!
//! usage: tractd [--model m.onnx --shape 1,3,224,224] [--mlock] [--dev /dev/tract]
//!               [--fixed-priority]
//! --fixed-priority is the control experiment: the channel is created with
//! _NTO_CHF_FIXED_PRIORITY, so the server thread keeps its own priority
//! instead of inheriting the client's.
//!
//! Clients write one input tensor (raw f32) and read back the output tensor.
//! `cat /dev/tract-info` shows what the service is doing.

#[cfg(not(any(target_os = "qnx", target_os = "nto")))]
fn main() {
    eprintln!("tractd is a QNX resource manager; build it for a QNX target");
    std::process::exit(1);
}

#[cfg(any(target_os = "qnx", target_os = "nto"))]
fn main() -> tract_onnx::prelude::TractResult<()> {
    qnx::run()
}

#[cfg(any(target_os = "qnx", target_os = "nto"))]
mod qnx {
    use std::ffi::{c_char, c_int, c_void, CString};
    use std::sync::atomic::{AtomicI32, AtomicU64, Ordering::Relaxed};
    use std::sync::{Mutex, OnceLock};
    use std::time::Instant;
    use tract_onnx::prelude::*;
    use tract_qnx_bench::{current_priority, lock_memory, synthetic_model};

    type Infer = Box<dyn FnMut(&[f32]) -> TractResult<Vec<f32>> + Send>;
    static MODEL: OnceLock<Mutex<Infer>> = OnceLock::new();
    static NAME: OnceLock<String> = OnceLock::new();
    static COUNT: AtomicU64 = AtomicU64::new(0);
    static LAST_NS: AtomicU64 = AtomicU64::new(0);
    static MAX_NS: AtomicU64 = AtomicU64::new(0);
    static LAST_PRIO: AtomicI32 = AtomicI32::new(0);
    static MIN_PRIO: AtomicI32 = AtomicI32::new(i32::MAX);
    static MAX_PRIO: AtomicI32 = AtomicI32::new(0);
    /// Requests served at each priority (index = priority).
    static BY_PRIO: [AtomicU64; 256] = [const { AtomicU64::new(0) }; 256];
    static FIXED: AtomicI32 = AtomicI32::new(0);

    extern "C" {
        fn tract_resmgr_set_fixed_priority(on: c_int);
        fn tract_resmgr_abilities_dropped() -> c_int;
        fn tract_resmgr_serve(
            dev: *const c_char,
            info: *const c_char,
            in_len: usize,
            out_cap: usize,
            infer: extern "C" fn(*const c_void, usize, *mut c_void, usize) -> usize,
            info_fn: extern "C" fn(*mut c_char, usize) -> usize,
        ) -> c_int;
    }

    /// Called by the resource manager for every write(). Runs on the dispatch
    /// thread, at the priority inherited from the client's message.
    extern "C" fn infer(inp: *const c_void, in_len: usize, out: *mut c_void, out_cap: usize) -> usize {
        let prio = current_priority();
        let input = unsafe { std::slice::from_raw_parts(inp as *const f32, in_len / 4) };
        let t = Instant::now();
        let result = (MODEL.get().unwrap().lock().unwrap())(input);
        let ns = t.elapsed().as_nanos() as u64;
        let Ok(scores) = result else { return 0 };
        let n = (scores.len() * 4).min(out_cap);
        unsafe { std::ptr::copy_nonoverlapping(scores.as_ptr() as *const u8, out as *mut u8, n) };
        COUNT.fetch_add(1, Relaxed);
        LAST_NS.store(ns, Relaxed);
        MAX_NS.fetch_max(ns, Relaxed);
        LAST_PRIO.store(prio, Relaxed);
        MIN_PRIO.fetch_min(prio, Relaxed);
        MAX_PRIO.fetch_max(prio, Relaxed);
        BY_PRIO[(prio.clamp(0, 255)) as usize].fetch_add(1, Relaxed);
        n
    }

    /// Text for `cat /dev/tract-info`.
    extern "C" fn info(buf: *mut c_char, cap: usize) -> usize {
        let n = COUNT.load(Relaxed);
        let channel = if FIXED.load(Relaxed) != 0 { "fixed priority (control: no inheritance)" } else { "inherits the client's priority" };
        let mut s = format!("model:      {}\nchannel:    {channel}\nrequests:   {n}\n", NAME.get().unwrap());
        if n > 0 {
            s += &format!(
                "inference:  last {:.2} us, worst {:.2} us\nserved at:  priority {} (last request), {}..{} (all requests)\n",
                LAST_NS.load(Relaxed) as f64 / 1000.0,
                MAX_NS.load(Relaxed) as f64 / 1000.0,
                LAST_PRIO.load(Relaxed),
                MIN_PRIO.load(Relaxed),
                MAX_PRIO.load(Relaxed),
            );
            for (p, c) in BY_PRIO.iter().enumerate() {
                let c = c.load(Relaxed);
                if c > 0 {
                    s += &format!("            priority {p}: {c} requests\n");
                }
            }
        }
        if unsafe { tract_resmgr_abilities_dropped() } != 0 {
            s += "abilities:  pathspace spawn fork setuid setgid reboot interrupt io: denied and locked\n";
        }
        let n = s.len().min(cap);
        unsafe { std::ptr::copy_nonoverlapping(s.as_ptr(), buf as *mut u8, n) };
        n
    }

    pub fn run() -> TractResult<()> {
        let (mut path, mut shape, mut mlock) = (None, None, false);
        let (mut dev_path, mut fixed) = ("/dev/tract".to_string(), false);
        let mut it = std::env::args().skip(1);
        while let Some(k) = it.next() {
            match k.as_str() {
                "--model" => path = it.next(),
                "--shape" => shape = it.next(),
                "--mlock" => mlock = true,
                "--dev" => dev_path = it.next().expect("--dev /dev/name"),
                "--fixed-priority" => fixed = true,
                other => panic!("unknown argument {other}"),
            }
        }
        let (name, model) = match &path {
            Some(p) => {
                let mut m = tract_onnx::onnx().model_for_path(p)?;
                if let Some(s) = &shape {
                    let dims: Vec<usize> = s.split(',').map(|d| d.parse().expect("--shape 1,3,224,224")).collect();
                    m = m.with_input_fact(0, f32::fact(&*dims).into())?;
                }
                (p.clone(), m.into_typed()?)
            }
            None => ("synthetic-mlp-64x256x256x16".to_string(), synthetic_model()?),
        };
        let model = model.into_optimized()?;
        let in_shape = model.input_fact(0)?.shape.as_concrete().expect("input shape must be known").to_vec();
        let out_len: usize =
            model.output_fact(0)?.shape.as_concrete().expect("output shape must be known").iter().product();
        let in_len: usize = in_shape.iter().product();
        let plan = model.into_runnable()?;

        let run: Infer = Box::new(move |data: &[f32]| {
            let input = Tensor::from_shape(&in_shape, data)?;
            let out = plan.run(tvec!(input.into()))?;
            Ok(out[0].to_plain_array_view::<f32>()?.iter().copied().collect())
        });
        MODEL.set(Mutex::new(run)).ok();
        NAME.set(name.clone()).ok();
        if mlock {
            match lock_memory() {
                Ok(()) => println!("tractd: memory locked"),
                Err(e) => println!("tractd: mlockall failed ({e})"),
            }
        }
        println!(
            "tractd: serving {name} at {dev_path} ({in_len} floats in, {out_len} floats out), {}",
            if fixed { "fixed-priority channel" } else { "priority-inheriting channel" }
        );
        FIXED.store(fixed as i32, Relaxed);
        unsafe { tract_resmgr_set_fixed_priority(fixed as c_int) };

        let (dev, inf) = (CString::new(dev_path.clone())?, CString::new(format!("{dev_path}-info"))?);
        let rc = unsafe { tract_resmgr_serve(dev.as_ptr(), inf.as_ptr(), in_len * 4, out_len * 4, infer, info) };
        bail!("resource manager stopped: {}", std::io::Error::from_raw_os_error(rc))
    }

    use tract_onnx::tract_core::internal::bail;
}
