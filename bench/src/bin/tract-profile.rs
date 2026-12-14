//! Per-operator time profile of a model, using tract's own profiler
//! (the code behind `tract dump --profile`). The full tract command-line
//! tool does not build for QNX 8.0 yet (its HTTP stack needs socket2), so
//! this calls the same library directly.
//!
//! usage: tract-profile --model mobilenetv2-7.onnx [--shape 1,3,224,224]
//!                      [--iters 200] [--warmup 20]
use std::sync::Arc;
use std::time::Duration;
use tract_libcli::annotations::Annotations;
use tract_libcli::display_params::DisplayParams;
use tract_libcli::profile::{profile, BenchLimits};
use tract_libcli::tensor::RunTensors;
use tract_libcli::terminal::render_summaries;
use tract_onnx::prelude::*;

fn arg(name: &str) -> Option<String> {
    let a: Vec<String> = std::env::args().collect();
    a.iter().position(|x| x == name).and_then(|i| a.get(i + 1).cloned())
}

fn main() -> TractResult<()> {
    let path = arg("--model").expect("--model FILE");
    let shape: Vec<usize> = arg("--shape")
        .unwrap_or_else(|| "1,3,224,224".into())
        .split(',')
        .map(|d| d.parse().expect("--shape takes numbers"))
        .collect();
    let iters: usize = arg("--iters").map(|s| s.parse().unwrap()).unwrap_or(200);
    let warmup: usize = arg("--warmup").map(|s| s.parse().unwrap()).unwrap_or(20);

    let model = tract_onnx::onnx()
        .model_for_path(&path)?
        .with_input_fact(0, f32::fact(shape.as_slice()).into())?
        .into_optimized()?;
    println!("model:   {} ({} nodes after optimisation), input {:?}", path, model.nodes().len(), shape);
    println!("iters:   {} (after {} warmup), one thread", iters, warmup);

    // A fixed, non-zero input: timings do not depend on the values.
    let n: usize = shape.iter().product();
    let data: Vec<f32> = (0..n).map(|i| ((i * 7919) % 255) as f32 / 255.0 - 0.5).collect();
    let input: TValue = Tensor::from_shape(&shape, &data)?.into();
    let inputs = RunTensors { sources: vec![tvec!(input)], streaming_input_len: None };

    let mut annotations = Annotations::from_model(&model)?;
    let plan = model.clone().into_runnable()?;
    let runnable: Arc<dyn Runnable> = Arc::new(plan);
    let limits = BenchLimits {
        warmup_loops: warmup,
        warmup_time: Duration::default(),
        max_loops: iters,
        max_time: Duration::from_secs(120),
    };
    profile(&runnable, &limits, &mut annotations, &inputs, None, false)?;
    let params = DisplayParams { profile: true, ..DisplayParams::default() };
    render_summaries(&model, &annotations, &params)
}
