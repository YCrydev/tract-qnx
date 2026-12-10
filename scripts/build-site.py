#!/usr/bin/env python3
"""Generate the tutorial pages in docs/tutorial/ and docs/benchmarks.html.

Plain static output, no dependencies: python3 scripts/build-site.py
The home page (docs/index.html) and docs/style.css are hand-written.
"""
from pathlib import Path

DOCS = Path(__file__).resolve().parent.parent / "docs"

STEPS = [
    ("index.html", "Overview"),
    ("01-setup.html", "Set up the toolchain"),
    ("02-port.html", "Build tract for QNX"),
    ("03-boot.html", "Boot QNX in QEMU"),
    ("04-classify.html", "Classify a picture"),
    ("05-measure.html", "Measure latency and jitter"),
    ("06-service.html", "Serve it as /dev/tract"),
]

PAGES = {}

PAGES["index.html"] = """
<p class="eyebrow">Tutorial</p>
<h1>Run a neural network on QNX 8.0, in pure Rust</h1>
<p class="lede">Six steps from an empty Linux machine to an image classifier running on QNX 8.0, with its latency and jitter measured. No C++ runtime, no Python on the target.</p>

<div data-viz="net3d" data-assets="../"></div>

<div class="note"><strong>What is different here.</strong> This is not a general Rust setup guide. It covers the parts you only hit when you run machine learning on QNX: a kernel registry that silently comes up empty, a missing random-number service, getting a model file onto a target with no disk, and measuring the slow tail, not the average.</div>

<h2>The whole journey</h2>
<p>Press a stage to read what happens there.</p>
<div data-viz="pipeline"></div>

<h2>What you need</h2>
<ul>
  <li>A Linux x86-64 machine (Ubuntu 22.04 or 24.04). QNX SDP 8.0 does not run on macOS or on ARM hosts. On a Mac, use a cloud VM; this tutorial was written that way.</li>
  <li>About 10 GB of free disk.</li>
  <li>A free myQNX account with the QNX SDP 8.0 non-commercial licence.</li>
</ul>

<h2>The steps</h2>
<div class="cards">
  <a class="card" href="01-setup.html"><span class="n">Step 1</span><h3>Set up the toolchain</h3><p>QNX SDP 8.0 from the command line, a pinned Rust nightly, and a first QNX binary.</p></a>
  <a class="card" href="02-port.html"><span class="n">Step 2</span><h3>Build tract for QNX</h3><p>Three problems in 122 crates, one of them silent, and how to find them.</p></a>
  <a class="card" href="03-boot.html"><span class="n">Step 3</span><h3>Boot QNX in QEMU</h3><p>A minimal boot image that carries your program and prints to the serial port.</p></a>
  <a class="card" href="04-classify.html"><span class="n">Step 4</span><h3>Classify a picture</h3><p>Load MobileNetV2 on QNX and check the answer matches the host.</p></a>
  <a class="card" href="05-measure.html"><span class="n">Step 5</span><h3>Measure latency and jitter</h3><p>Real-time priority, locked memory, and reading 10,000 samples.</p></a>
  <a class="card" href="06-service.html"><span class="n">Step 6</span><h3>Serve it as /dev/tract</h3><p>A resource manager other programs call, served at the caller's priority.</p></a>
</div>
<h2>Check your work at any point</h2>
<p>One script runs every step of this tutorial and compares the result with what the pages show. It prints PASS or FAIL per step and takes under a minute once things are built.</p>
<pre>scripts/check-tutorial.sh
PASS  3 boot: QNX 8.0 boots in QEMU and runs the model
      QNX localhost 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64
PASS  4 classify: MobileNetV2 names the test photo on QNX
         74.4%  [652] n03763968 military uniform
...
All steps passed.</pre>
"""

PAGES["01-host.html"] = """
<p class="eyebrow">Step 1</p>
<h1>Set up the host</h1>
<p class="lede">Install the QNX Software Development Platform (SDP) 8.0. It provides <code>qcc</code>, the compiler driver Rust uses as its linker, plus the QNX libraries and headers.</p>

<h2>Get the licence</h2>
<ol>
  <li>Create a myQNX account at <a href="https://www.qnx.com/">qnx.com</a>.</li>
  <li>Request the free "QNX SDP 8.0 Non-Commercial" licence and accept its agreement.</li>
  <li>In the licence manager, deploy the licence to your own account.</li>
  <li>Download "QNX Software Center" for Linux hosts.</li>
</ol>

<h2>Install the base packages</h2>
<pre>sudo apt-get update
sudo apt-get install -y build-essential git curl unzip qemu-system-x86 qemu-utils</pre>

<h2>Install QNX Software Center</h2>
<pre>chmod +x qnx-setup-*-linux.run
./qnx-setup-*-linux.run</pre>
<p>Accept the defaults. It installs to <code>~/qnx/qnxsoftwarecenter</code>.</p>

<h2>Install SDP 8.0 without a desktop</h2>
<p>The Software Center has a command-line tool, which is what you want on a server. Every command needs your myQNX login.</p>
<pre>CLT=~/qnx/qnxsoftwarecenter/qnxsoftwarecenter_clt
read -r -p "myQNX email: " QUSER
read -r -s -p "myQNX password: " QPASS; echo
q() { "$CLT" -myqnx.user "$QUSER" -myqnx.password "$QPASS" "$@"; }

q -syncLicenseKeys -activateAll        # fetch and activate the licence
q -mirrorBaseline qnx800               # fetch the SDP 8.0 package list
q -installBaseline com.qnx.qnx800 -destination ~/qnx800
unset QPASS</pre>
<div class="note"><strong>Two things that trip people up.</strong> Without <code>-activateAll</code> the licence shows as "Disabled". Without <code>-mirrorBaseline</code> the install fails with "Cannot find anything in local repository".</div>

<h2>Check it</h2>
<pre>source ~/qnx800/qnxsdp-env.sh
which qcc ntox86_64-ar
echo $QNX_HOST $QNX_TARGET</pre>
<p>The install is about 3.6 GB. You need to run <code>source ~/qnx800/qnxsdp-env.sh</code> in every new shell before building.</p>
"""

PAGES["02-rust.html"] = """
<p class="eyebrow">Step 2</p>
<h1>Install Rust for QNX</h1>
<p class="lede">QNX 8.0 is a Tier 3 Rust target. There is no prebuilt standard library, so you build it yourself as part of each compile. That needs a nightly toolchain.</p>

<h2>Install rustup and a pinned nightly</h2>
<pre>curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source ~/.cargo/env
rustup toolchain install nightly-2026-12-01 --component rust-src</pre>
<p>Pin the date. Tier 3 targets can break between nightlies, and a pinned date makes your build repeatable. In a project, put this in <code>rust-toolchain.toml</code>:</p>
<pre>[toolchain]
channel = "nightly-2026-12-01"
components = ["rust-src"]</pre>

<h2>The target names changed</h2>
<div class="table-scroll"><table>
  <thead><tr><th></th><th>Older nightlies</th><th>Current nightlies</th></tr></thead>
  <tbody>
    <tr><td>x86-64 target</td><td><code>x86_64-pc-nto-qnx800</code></td><td><code>x86_64-pc-qnx</code></td></tr>
    <tr><td>AArch64 target</td><td><code>aarch64-unknown-nto-qnx800</code></td><td><code>aarch64-unknown-qnx</code></td></tr>
    <tr><td><code>target_os</code> in <code>cfg</code></td><td><code>"nto"</code></td><td><code>"qnx"</code></td></tr>
  </tbody>
</table></div>
<p>If you see "could not find specification for target", you are using a name from the wrong column. Check what your toolchain knows:</p>
<pre>rustc +nightly-2026-12-01 --print target-list | grep qnx</pre>
<div class="note"><strong>Writing portable code.</strong> When you add a QNX-specific branch to a crate, cover both names so it works on old and new toolchains: <code>#[cfg(any(target_os = "qnx", target_os = "nto"))]</code>.</div>
"""

PAGES["03-hello.html"] = """
<p class="eyebrow">Step 3</p>
<h1>Build hello world</h1>
<p class="lede">Cross-compile a small program and confirm the output is a QNX executable.</p>

<pre>cargo new hello-qnx &amp;&amp; cd hello-qnx
cat &gt; rust-toolchain.toml &lt;&lt;'EOF'
[toolchain]
channel = "nightly-2026-12-01"
components = ["rust-src"]
EOF</pre>

<h2>Build</h2>
<pre>source ~/qnx800/qnxsdp-env.sh
cargo build --release \\
  -Zbuild-std=std,panic_abort \\
  --target x86_64-pc-qnx</pre>
<p>What the flags do:</p>
<ul>
  <li><code>-Zbuild-std=std,panic_abort</code> compiles Rust's standard library for QNX from source, because none is shipped.</li>
  <li><code>--target x86_64-pc-qnx</code> selects QNX 8.0 on x86-64. Rust calls <code>qcc</code> to link, which is why the SDP environment must be loaded first.</li>
</ul>

<h2>Check the result</h2>
<pre>file target/x86_64-pc-qnx/release/hello-qnx</pre>
<p>Look for the QNX loader in the output:</p>
<pre>ELF 64-bit LSB pie executable, x86-64, ... interpreter /usr/lib/ldqnx-64.so.2</pre>
<p>That interpreter path is how you know it is a QNX binary and not a Linux one.</p>

<div class="note"><strong>No SDK on this machine?</strong> You can still type-check for QNX with <code>cargo check</code> and the same flags. Pure-Rust crates need nothing else. Crates that compile C or assembly need a stand-in compiler; see <code>scripts/check-nosdk.sh</code> in the repository.</div>
"""

PAGES["04-port.html"] = """
<p class="eyebrow">Step 2</p>
<h1>Build tract for QNX</h1>
<p class="lede">Hello world always works. Real projects pull in dozens of crates, and a few will assume Linux. Here is how the tract port went: 122 crates, three problems, one of them silent.</p>

<h2>The method</h2>
<ol>
  <li>Run <code>cargo check</code> for the QNX target and read the first error.</li>
  <li>Decide which kind it is: a missing libc function, or a build script that needs a C toolchain.</li>
  <li>Fix it in the smallest place, keep the fix behind a <code>cfg</code>, and save it as a patch.</li>
  <li>Repeat until it builds.</li>
</ol>

<h2>Problem 1: a libc function QNX does not have</h2>
<p><code>memmap2</code> failed to compile:</p>
<pre>error[E0425]: cannot find function `madvise` in crate `libc`
error[E0425]: cannot find value `MADV_NORMAL` in crate `libc`</pre>
<p>QNX has no <code>madvise()</code>. It has the POSIX version, <code>posix_madvise()</code>, which does the same job for the common hints. The fix keeps other systems untouched:</p>
<pre>#[cfg(not(any(target_os = "qnx", target_os = "nto")))]
Normal = libc::MADV_NORMAL,
#[cfg(any(target_os = "qnx", target_os = "nto"))]
Normal = libc::POSIX_MADV_NORMAL,</pre>
<pre>#[cfg(any(target_os = "qnx", target_os = "nto"))]
{
    // posix_madvise returns the error number directly
    let rc = libc::posix_madvise(ptr, len, advice);
    if rc != 0 { return Err(io::Error::from_raw_os_error(rc)); }
}</pre>
<p>One difference to remember: <code>madvise</code> returns -1 and sets <code>errno</code>, while <code>posix_madvise</code> returns the error number itself.</p>

<h3>Using a patched crate</h3>
<p>Copy the crate into your repository and point Cargo at it. Every crate in the tree then uses your copy:</p>
<pre>[patch.crates-io]
memmap2 = { path = "third_party/memmap2" }</pre>
<p>Keep the change as a diff too (<code>patches/memmap2-0.9.12-qnx.patch</code>), so it can be reviewed and sent upstream.</p>

<h2>Problem 2: a build script that compiles assembly</h2>
<p><code>tract-linalg</code> assembles hand-written SIMD kernels in its build script, using the <code>cc</code> crate. For a QNX target, <code>cc</code> looks for <code>qcc</code> and the QNX archiver (<code>ntox86_64-ar</code> or <code>ntoaarch64-ar</code>).</p>
<p>No source change is needed. The fix is the environment:</p>
<pre>source ~/qnx800/qnxsdp-env.sh</pre>
<p>If you see "failed to find tool qcc", this line was not run in the current shell.</p>

<h2>Problem 3: it builds, links, and does nothing</h2>
<p>This one produced no compile error at all. The program started on QNX and failed at run time:</p>
<pre>Error: running pass codegen
    0: codegen node #18 "fc0" EinSumMatMul
    1: Condition failed: `suitable.len() &gt; 0` (0 vs 0)</pre>
<p>tract found zero matrix-multiply kernels. It registers them with the <code>inventory</code> crate, which runs small constructor functions before <code>main</code> by placing them in the <code>.init_array</code> section. <code>inventory</code> only does that for systems on a fixed list, and the list has QNX under its old name:</p>
<pre>target_os = "netbsd",
target_os = "nto",
target_os = "qnx",      // the one-line fix
target_os = "openbsd",</pre>
<p>On the renamed target, nothing matched, so no constructor was emitted and the registry stayed empty. The fix is sent upstream as <a href="https://github.com/dtolnay/inventory/pull/94">inventory #94</a>.</p>
<h3>See it happen</h3>
<p>Switch between the two versions. The only difference is one line in the list.</p>
<div data-viz="bug"></div>
<div class="note"><strong>The lesson.</strong> After the target rename, search your dependency tree for <code>target_os = "nto"</code>. Each hit is code that used to run on QNX and is now skipped without an error: <code>grep -rn 'target_os = "nto"' ~/.cargo/registry/src</code></div>

<h2>Build the port</h2>
<pre>git clone https://github.com/YCrydev/tract-qnx &amp;&amp; cd tract-qnx
source ~/qnx800/qnxsdp-env.sh
scripts/build-qnx.sh x86_64</pre>
<p>The result is <code>target/x86_64-pc-qnx/release/tract-qnx-bench</code>, a QNX 8.0 executable of about 27 MB.</p>
<h2>Check the port with tract's own tests</h2>
<p>A program that links is not yet a program that works: the missing-kernel bug above compiled without a warning. The strongest check available is tract's own test suite, run on the target.</p>
<pre>scripts/build-tests.sh     # clone tract v0.23.11, patch, cross-compile the tests
scripts/run-tests.sh       # boot QNX with a RAM disk and run them</pre>
<div class="table-scroll"><table>
  <thead><tr><th>Crate</th><th class="num">Passed</th><th class="num">Failed</th><th class="num">Ignored</th></tr></thead>
  <tbody>
    <tr><td><code>tract-data</code></td><td class="num">213</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><code>tract-linalg</code></td><td class="num">5,025</td><td class="num">0</td><td class="num">3</td></tr>
    <tr><td><code>tract-core</code></td><td class="num">413</td><td class="num">0</td><td class="num">3</td></tr>
    <tr><td><code>tract-hir</code></td><td class="num">70</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><code>tract-nnef</code></td><td class="num">49</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><code>tract-onnx-opl</code></td><td class="num">0</td><td class="num">0</td><td class="num">1</td></tr>
    <tr><td><code>tract-onnx</code></td><td class="num">39</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><strong>Total</strong></td><td class="num"><strong>5,809</strong></td><td class="num"><strong>0</strong></td><td class="num"><strong>7</strong></td></tr>
  </tbody>
</table></div>
<p>Expected last lines of the run:</p>
<pre>== tract_onnx

running 39 tests
.......................................
test result: ok. 39 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.05s</pre>
<div class="note"><strong>Two QNX details the tests exposed.</strong> First, QNX's default <code>/tmp</code> is <code>/dev/shmem</code>, which stores flat files only: <code>mkdir</code> fails there with error 89. The test image therefore starts <code>devb-ram</code>, formats it with <code>mkqnx6fs</code> and mounts it with <code>-o sync=none</code> (a RAM disk has no flush, and the QNX6 filesystem refuses to mount without that option). Second, three crates used only by the tests still check for <code>target_os = "nto"</code>; the patches are in <code>patches/tests/</code>.</div>
"""

PAGES["05-run.html"] = """
<p class="eyebrow">Step 3</p>
<h1>Boot QNX in QEMU</h1>
<p class="lede">Boot QNX 8.0 in a virtual machine on the build host and run the program inside it. No network, no disk: the program rides inside the boot image and prints to the serial port.</p>

<h2>One command</h2>
<pre>source ~/qnx800/qnxsdp-env.sh
scripts/build-qnx.sh x86_64
scripts/run-qemu.sh --iters 10000 --warmup 1000 --mlock --fifo 50</pre>
<p>About ten seconds later you get the QNX boot messages and the benchmark output:</p>
<pre>QNX localhost 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64
tract-qnx: QNX 8.0 is up, starting benchmark
mlockall: ok
sched: SCHED_FIFO priority 50
os:      qnx x86_64
model:   synthetic-mlp-64x256x256x16 (13 nodes after optimisation), input [1, 64]
iters:   10000 (after 1000 warmup)
latency (us):
  min         12.74
  p50         13.14
  ...</pre>

<h2>Watch the boot</h2>
<p>These are the real lines QNX prints, replayed. The left side shows which layer is speaking.</p>
<div data-viz="boot"></div>

<h2>How it works</h2>
<p>QNX boots from an image file system (IFS): one file holding the kernel, a startup script, and any files you add. <code>mkifs</code> builds it from a text description, <code>qemu/bench.build.in</code>.</p>
<h3>The boot section</h3>
<pre>[image=20m]
[virtual=x86_64,multiboot] boot = {
    startup-x86 -D8250..115200 -zz
    PATH=/proc/boot
    LD_LIBRARY_PATH=/proc/boot
    [+keeplinked] LDQNX=/proc/boot/ldqnx-64.so.2 CONFIG_PATH=/proc/boot procnto-smp-instr
}</pre>
<p><code>multiboot</code> lets QEMU load the image directly with <code>-kernel</code>. Everything in the image appears under <code>/proc/boot</code>.</p>
<h3>The startup script</h3>
<pre>[+script] startup-script = {
    procmgr_symlink /proc/boot/ldqnx-64.so.2 /usr/lib/ldqnx-64.so.2
    devc-ser8250 -e -b115200 &amp;
    waitfor /dev/ser1
    reopen /dev/ser1
    random
    waitfor /dev/random
    tract-qnx-bench --iters 10000 --warmup 1000 --mlock --fifo 50
}</pre>
<ul>
  <li>The symlink puts the program loader where every QNX executable expects it.</li>
  <li><code>devc-ser8250</code> is the serial driver; <code>reopen</code> sends output to it.</li>
  <li><code>random</code> provides <code>/dev/random</code>. See the note below.</li>
</ul>
<h3>The files</h3>
<p>List the program and every shared library it needs. Find them with <code>ntox86_64-readelf -d &lt;file&gt; | grep NEEDED</code>, and repeat for each library and service you add.</p>
<pre>ldqnx-64.so.2
libc.so.6
libm.so.3
libgcc_s.so.1
tract-qnx-bench=/path/to/target/x86_64-pc-qnx/release/tract-qnx-bench</pre>

<div class="note"><strong>Rust programs need <code>/dev/random</code>.</strong> Without the <code>random</code> service, the first <code>HashMap</code> panics with "failed to generate random data". A minimal QNX image does not start it for you. <code>random</code> in turn needs its crypto libraries and a <code>qcrypto.conf</code>; the full list is in <code>qemu/bench.build.in</code>.</div>

<h2>Start QEMU by hand</h2>
<pre>mkifs target/qemu/bench.build target/qemu/ifs.bin
qemu-system-x86_64 -enable-kvm -cpu host -smp 2 -m 1G \\
  -kernel target/qemu/ifs.bin -display none -monitor none -serial stdio</pre>
<p>Drop <code>-enable-kvm -cpu host</code> if the host has no KVM. It still works, only slower.</p>
"""

PAGES["04-classify.html"] = """
<p class="eyebrow">Step 4</p>
<h1>Classify a picture</h1>
<p class="lede">Run a real ONNX model on QNX 8.0: MobileNetV2 looks at a photo and names what is in it. Then check that QNX and the Linux host give the same answer.</p>

<div data-viz="net3d" data-assets="../"></div>

<h2>One command</h2>
<pre>scripts/run-mobilenet.sh</pre>
<p>It downloads the model (14 MB, from the ONNX model zoo) and the label list, packs them into the boot image with the test photo, boots QNX and runs the classifier. This is the output from QNX:</p>
<pre>QNX localhost 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64
tract-qnx: QNX 8.0 is up, starting benchmark
image:   /proc/boot/grace_hopper_224.ppm
top-5:
   74.4%  [652] n03763968 military uniform
    8.1%  [834] n04350905 suit, suit of clothes
    4.0%  [457] n02883205 bow tie, bow-tie, bowtie
    1.9%  [906] n04591157 Windsor tie
    1.3%  [610] n03595614 jersey, T-shirt, tee shirt
os:      qnx x86_64
model:   /proc/boot/mobilenetv2-7.onnx (324 nodes after optimisation), input [1, 3, 224, 224]</pre>
<p>The photo is Grace Hopper in naval uniform, so "military uniform" is correct.</p>

<h2>Check it against the host</h2>
<p>Build the same program for Linux and run it on the same files:</p>
<pre>cargo build --release -p tract-qnx-bench
./target/release/tract-qnx-bench --model models/mobilenetv2-7.onnx \\
  --image assets/grace_hopper_224.ppm --labels models/synset.txt</pre>
<div class="table-scroll"><table>
  <thead><tr><th>Class</th><th>QNX 8.0</th><th>Linux host</th></tr></thead>
  <tbody>
    <tr><td>military uniform</td><td class="num">74.4%</td><td class="num">74.4%</td></tr>
    <tr><td>suit</td><td class="num">8.1%</td><td class="num">8.1%</td></tr>
    <tr><td>bow tie</td><td class="num">4.0%</td><td class="num">4.0%</td></tr>
    <tr><td>Windsor tie</td><td class="num">1.9%</td><td class="num">1.9%</td></tr>
    <tr><td>jersey, T-shirt</td><td class="num">1.3%</td><td class="num">1.3%</td></tr>
  </tbody>
</table></div>
<p>Same five classes, same scores to one decimal place. The port computes the same thing.</p>

<h2>Getting files onto a target with no disk</h2>
<p>The image from step 3 has no file system and no network. Extra files ride in the boot image and show up under <code>/proc/boot</code>. <code>scripts/run-qemu.sh</code> takes them in <code>BENCH_FILES</code>:</p>
<pre>BENCH_FILES="models/mobilenetv2-7.onnx models/synset.txt assets/grace_hopper_224.ppm" \\
  scripts/run-qemu.sh --model /proc/boot/mobilenetv2-7.onnx \\
  --image /proc/boot/grace_hopper_224.ppm --labels /proc/boot/synset.txt</pre>
<p>Each one becomes a line in the <code>mkifs</code> build file:</p>
<pre>[perms=0444] mobilenetv2-7.onnx=/home/you/tract-qnx/models/mobilenetv2-7.onnx</pre>

<h2>The code</h2>
<p>Loading and running an ONNX model with tract takes a few lines. This is the core of <code>bench/src/main.rs</code>:</p>
<pre>let model = tract_onnx::onnx()
    .model_for_path("/proc/boot/mobilenetv2-7.onnx")?
    .with_input_fact(0, f32::fact([1, 3, 224, 224]).into())?   // pin the batch size
    .into_typed()?
    .into_optimized()?
    .into_runnable()?;
let scores = model.run(tvec!(image.into()))?;</pre>
<ul>
  <li>Model zoo files often leave the batch size open. <code>with_input_fact</code> pins it so tract can optimise the whole graph ahead of time.</li>
  <li>The picture is a 224 × 224 binary PPM, read with 30 lines of Rust and no image library, to keep the target free of extra dependencies.</li>
  <li>Pixels are scaled with the usual ImageNet mean and standard deviation, in channel-first order.</li>
</ul>

<h2>Speed</h2>
<p>Median time per picture, single thread, 300 runs:</p>
<div class="table-scroll"><table>
  <thead><tr><th>System</th><th>p50</th><th>p99</th><th>max</th></tr></thead>
  <tbody>
    <tr><td>QNX 8.0 guest (QEMU with KVM)</td><td class="num">85.2 ms</td><td class="num">97.3 ms</td><td class="num">103.0 ms</td></tr>
    <tr><td>Linux host</td><td class="num">40.5 ms</td><td class="num">45.2 ms</td><td class="num">47.7 ms</td></tr>
  </tbody>
</table></div>
<div class="note"><strong>An open question.</strong> The QNX guest is about twice as slow on this model, a bigger gap than on the small model in step 5 (1.4 times). The cause has not been pinned down. Likely candidates are the cost of memory access under two layers of virtualization, or a different choice of SIMD kernel. Treat the QNX figure as an upper bound, not a property of QNX.</div>
"""

PAGES["05-measure.html"] = """
<p class="eyebrow">Step 5</p>
<h1>Measure latency and jitter</h1>
<p class="lede">A control loop does not care how fast inference is on average. It cares how late the slowest run can be. This step measures that.</p>

<h2>Run it</h2>
<pre>scripts/run-qemu.sh --iters 10000 --warmup 1000 --mlock --fifo 50</pre>
<pre>mlockall: ok
sched: SCHED_FIFO priority 50
os:      qnx x86_64
model:   synthetic-mlp-64x256x256x16 (13 nodes after optimisation), input [1, 64]
iters:   10000 (after 1000 warmup)
latency (us):
  min         12.74
  p50         13.14
  p99         46.45
  p99.9       72.15
  max        263.12</pre>
<p>The default model is a small network of the size used for control policies: 64 inputs, two hidden layers of 256, 16 outputs.</p>

<h2>Every run, not a summary</h2>
<p>Each dot is one of 10,000 real runs. Most land in a tight column; the stragglers to the right are the jitter. Drag the deadline to count how many runs would have been late.</p>
<div data-viz="samples"></div>

<h2>Keeping a deadline while the machine is busy</h2>
<p>This is the reason to run inference on a real-time OS. Four busy threads keep both CPUs of the QNX guest at 100%. The network then runs twice: once with default scheduling, once at real-time priority (<code>SCHED_FIFO</code> 50). The deadline is 100 microseconds.</p>
<div data-viz="samples" data-set="load"></div>
<div class="table-scroll"><table>
  <thead><tr><th>QNX 8.0 guest, CPUs busy</th><th>p50</th><th>p99.9</th><th>worst run</th><th>missed 100 µs deadline</th></tr></thead>
  <tbody>
    <tr><td>Default scheduling</td><td class="num">13.75 µs</td><td class="num">7,174 µs</td><td class="num">7,369 µs</td><td class="num">827 of 200,000</td></tr>
    <tr><td><code>SCHED_FIFO</code> priority 50</td><td class="num">13.44 µs</td><td class="num">66 µs</td><td class="num">346 µs</td><td class="num">28 of 200,000</td></tr>
  </tbody>
</table></div>
<p>Median of three runs of 200,000 inferences each; the chart shows a separate run of 10,000. With default scheduling the inference thread shares the CPUs with the busy threads, and about one run in 240 waits several milliseconds for its turn. At real-time priority QNX runs it first: the slow tail shrinks about 100 times and the worst run about 20 times. The typical run does not change at all.</p>
<p>The few remaining misses with <code>SCHED_FIFO</code> match the idle measurements, so they are most likely the hypervisor pausing the guest, which no guest OS can prevent.</p>
<pre>scripts/run-qemu.sh --iters 200000 --warmup 1000 --mlock --deadline 100 --hog 4            # default
scripts/run-qemu.sh --iters 200000 --warmup 1000 --mlock --deadline 100 --hog 4 --fifo 50  # real-time</pre>

<h2>What the flags do</h2>
<div class="table-scroll"><table>
  <thead><tr><th>Flag</th><th>What it does</th><th>Why</th></tr></thead>
  <tbody>
    <tr><td><code>--warmup 1000</code></td><td>Runs the model 1,000 times before timing.</td><td>The first runs pay for cold caches and lazy setup.</td></tr>
    <tr><td><code>--mlock</code></td><td>Calls <code>mlockall(MCL_CURRENT | MCL_FUTURE)</code>.</td><td>Keeps every page in memory so a page fault cannot land inside a timed run.</td></tr>
    <tr><td><code>--fifo 50</code></td><td>Switches the thread to <code>SCHED_FIFO</code> at priority 50.</td><td>Nothing of lower priority can preempt it. This is how a real-time task would run.</td></tr>
    <tr><td><code>--hog 4</code></td><td>Starts 4 busy threads at the default priority.</td><td>Simulates the rest of a busy system competing for the CPUs.</td></tr>
    <tr><td><code>--deadline 100</code></td><td>Counts runs slower than 100 µs.</td><td>Turns the distribution into the one number a control loop cares about.</td></tr>
    <tr><td><code>--csv -</code></td><td>Prints every sample.</td><td>The target has no disk, so samples come out over the serial port.</td></tr>
  </tbody>
</table></div>
<p>Both calls are plain POSIX through the <code>libc</code> crate, and work unchanged on QNX:</p>
<pre>libc::mlockall(libc::MCL_CURRENT | libc::MCL_FUTURE);

let mut p: libc::sched_param = std::mem::zeroed();
p.sched_priority = 50;
libc::pthread_setschedparam(libc::pthread_self(), libc::SCHED_FIFO, &amp;p);</pre>

<h2>Reading the numbers</h2>
<ul>
  <li><strong>p50</strong> is the typical run. Half are faster.</li>
  <li><strong>p99</strong> and <strong>p99.9</strong> are the slow tail: 1 run in 100, 1 in 1,000.</li>
  <li><strong>max</strong> is the worst run seen. For a hard deadline this is the number that matters, and it only gets worse the longer you measure.</li>
</ul>
<div class="note"><strong>What a virtual machine does to this.</strong> In QEMU on a cloud VM, the hypervisor can pause the whole guest. Those pauses show up as the far-right dots, and QNX cannot prevent them. To learn QNX's own worst case you need real hardware. What this setup does prove is that the port is correct and that the typical run is steady.</div>

<p>The full tables, including three repeated runs, are on the <a href="../benchmarks.html">benchmarks page</a>.</p>
"""

PAGES["06-service.html"] = """
<p class="eyebrow">Step 6</p>
<h1>Serve it as /dev/tract</h1>
<p class="lede">So far the model lives inside one program. On QNX the natural way to share it is a resource manager: a process that appears as a file, so any other program can ask for a prediction with <code>open</code>, <code>write</code> and <code>read</code>.</p>

<h2>Run it</h2>
<pre>scripts/run-service.sh</pre>
<pre>QNX localhost 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64
tractd: serving /proc/boot/mobilenetv2-7.onnx at /dev/tract (150528 floats in, 1000 floats out)
crw-rw-rw-  1 0 0 0,   1 2026-12-08 19:34 /dev/tract
cr--r--r--  1 0 0 0,   1 2026-12-08 19:34 /dev/tract-info
client:  priority 10, 0 busy threads in the background
answer from /dev/tract:
   74.4%  [652] n03763968 military uniform
    8.1%  [834] n04350905 suit, suit of clothes
    4.0%  [457] n02883205 bow tie, bow-tie, bowtie
model:      /proc/boot/mobilenetv2-7.onnx
requests:   20
inference:  last 85670.76 us, worst 95770.06 us
served at:  priority 10 (last request), 10..10 (all requests)</pre>
<p>Two programs are involved. <code>tractd</code> owns the model. <code>tract-client</code> knows nothing about tract or ONNX: it writes 150,528 numbers to a file and reads 1,000 back. The last four lines are <code>cat /dev/tract-info</code>.</p>

<h2>The interface</h2>
<div class="table-scroll"><table>
  <thead><tr><th>Call</th><th>What happens</th></tr></thead>
  <tbody>
    <tr><td><code>write(fd, input, n)</code></td><td>One whole input tensor as raw 32-bit floats. The server runs the model before the call returns.</td></tr>
    <tr><td><code>read(fd, output, n)</code></td><td>The output tensor, as raw 32-bit floats.</td></tr>
    <tr><td><code>cat /dev/tract-info</code></td><td>Model name, request count, last and worst inference time, and the priority requests were served at.</td></tr>
  </tbody>
</table></div>
<p>A client in any language is a few lines. In Rust:</p>
<pre>let mut f = OpenOptions::new().read(true).write(true).open("/dev/tract")?;
f.write_all(input_bytes)?;        // blocks until the inference is done
let n = f.read(&amp;mut output)?;</pre>

<h2>How it is built</h2>
<p>QNX's resource manager library is a C API, and the Rust <code>libc</code> crate does not cover it. So the service is two pieces: a 100-line C shim (<code>bench/c/resmgr.c</code>) that registers the names and handles <code>read</code> and <code>write</code> messages, and Rust code (<code>bench/src/bin/tractd.rs</code>) that owns the model and is called back for each request.</p>
<pre>/* resmgr.c: the write handler */
size_t n = _IO_WRITE_GET_NBYTES(msg);
if (n != g_in_len) return EINVAL;                 /* one whole tensor per write */
resmgr_msgread(ctp, g_in, n, sizeof(msg-&gt;i));     /* copy it from the client */
g_out_len = g_infer(g_in, n, g_out, g_out_cap);   /* call into Rust */</pre>
<pre>// build.rs: compile the shim only for QNX, with qcc
if os == "qnx" || os == "nto" {
    cc::Build::new().file("c/resmgr.c").compile("tract_resmgr");
}</pre>
<div class="note"><strong>Header order matters.</strong> Include <code>&lt;sys/iofunc.h&gt;</code> before <code>&lt;sys/dispatch.h&gt;</code>. The other way round, the handler's <code>ocb</code> argument is a <code>void *</code> and <code>ocb-&gt;offset</code> does not compile.</div>

<h2>The QNX part: the server runs at the caller's priority</h2>
<p>A request to a resource manager is a QNX message. When the server receives it, the kernel raises or lowers the server thread to the sender's priority. Nothing in <code>tractd</code> asks for this. It means an urgent client gets an urgent answer, even from a shared service, and a background client cannot hold it up.</p>
<pre>scripts/run-service.sh priority</pre>
<p>This starts <code>tractd</code> at the default priority, keeps both CPUs busy with four threads, and sends 5,000 requests from a default-priority client, then 5,000 from a real-time one.</p>
<div class="table-scroll"><table>
  <thead><tr><th>Client, CPUs busy</th><th>Server ran at</th><th>Round trip p50</th><th>p99</th><th>worst</th></tr></thead>
  <tbody>
    <tr><td>Default priority (10)</td><td class="num">priority 10</td><td class="num">13,000 µs</td><td class="num">21,032 µs</td><td class="num">25,009 µs</td></tr>
    <tr><td><code>SCHED_FIFO</code> priority 50</td><td class="num">priority 50</td><td class="num">21.9 µs</td><td class="num">129 µs</td><td class="num">341 µs</td></tr>
  </tbody>
</table></div>
<h3>Control: is it really priority inheritance?</h3>
<p>The table above compares two clients at different priorities, so on its own it does not prove the server inherited anything. The control runs the same server code on a channel created with <code>_NTO_CHF_FIXED_PRIORITY</code>, where the server thread keeps its own priority 10. The client is at <code>SCHED_FIFO</code> 50 and sends one request every millisecond. The load runs at <code>SCHED_FIFO</code> 30, between the two, busy 8 ms of every 10 ms on both CPUs. Three runs of 5,000 requests each:</p>
<div class="table-scroll"><table>
  <thead><tr><th>Channel</th><th>Server ran at</th><th>Requests over 1 ms</th><th>p99</th><th>Worst</th></tr></thead>
  <tbody>
    <tr><td>Inherits the client's priority (<code>/dev/tract</code>)</td><td class="num">priority 50</td><td class="num">0 of 5,000 in every run</td><td class="num">208 to 290 µs</td><td class="num">337 to 380 µs</td></tr>
    <tr><td>Fixed priority (<code>tractd --fixed-priority</code>)</td><td class="num">priority 10</td><td class="num">501 of 5,000 in every run</td><td class="num">7.2 to 8.0 ms</td><td class="num">7.7 to 8.2 ms</td></tr>
  </tbody>
</table></div>
<p>On the fixed-priority channel the server cannot run while the priority 30 load is busy, so one request in every 10 ms waits for the load to pause. With inheritance the server runs at 50, above the load, and no request waits. This is priority inversion, and the channel flag is the only difference.</p>
<p>A second control keeps the load at the default priority, like the table above. There the fixed-priority server still answers in 21 µs at the median, because QNX hands the CPU straight to it, but its worst answers take 8 to 15 ms against 0.3 ms with inheritance. Raw logs: <code>results/service-control-qnx-x86_64-{1,2,3}.log</code>.</p>

<p>Median of three runs, small control-policy model. <code>tractd</code> itself reports the priority it ran at: 10 for the first client, 50 for the second, with no change to the server between them. The default-priority client is not slow because the model is slow (the model and the server are the same in both rows); it is slow because each request has to wait its turn behind the busy threads, twice.</p>
<pre>--- client at SCHED_FIFO 50, CPUs busy
client:  priority 50, 4 busy threads in the background
round trip over 5000 requests (us): p50 21.70  p99 121.77  p99.9 266.12  max 341.46
served at:  priority 50 (last request), 10..50 (all requests)</pre>

<h2>A control loop that depends on it: balancing a pole</h2>
<p>Latency tables are abstract. This is the same effect with a consequence. A cart balances a 3 cm pole; left alone, a pole that short tips over in about a twentieth of a second. Every motor command is an answer from a small policy network (4 inputs, two hidden layers of 32, trained to imitate an LQR controller) served by <code>tractd</code>.</p>
<div data-viz="balance"></div>
<div class="table-scroll"><table>
  <thead><tr><th>Controller</th><th class="num">Answer time (p50)</th><th class="num">Commands per second</th><th>Result</th></tr></thead>
  <tbody>
    <tr><td>Default priority, CPUs idle</td><td class="num">150 to 166 µs</td><td class="num">500</td><td>Balanced 10 s, 3 of 3 runs</td></tr>
    <tr><td>Default priority, CPUs busy</td><td class="num">13 to 14 ms</td><td class="num">71 to 73</td><td>Fell after 0.75 s, 0.29 s, 1.67 s</td></tr>
    <tr><td><code>SCHED_FIFO</code> 50, CPUs busy</td><td class="num">48 to 65 µs</td><td class="num">500</td><td>Balanced 10 s, 3 of 3 runs</td></tr>
  </tbody>
</table></div>
<p>Three runs each, 10 seconds per run. The network, the server and the load are identical in the last two rows. Only the controller's priority differs, and QNX hands that priority to the server with each request.</p>
<pre>scripts/run-balance.sh
--- controller at default priority, CPUs idle
controller: priority 10, 0 busy threads in the background
commands:   5001 in 10.00 s (500 per second)
answer time (us): p50 166.1  p99 250.3  max 462.1
result:     BALANCED for 10 s, largest tilt 1.1 degrees
--- controller at default priority, CPUs busy
controller: priority 10, 4 busy threads in the background
commands:   73 in 1.03 s (71 per second)
answer time (us): p50 13997.0  p99 19980.1  max 21988.0
result:     FELL after 0.75 s
--- controller at SCHED_FIFO 50, CPUs busy
controller: priority 50, 4 busy threads in the background
commands:   5005 in 10.00 s (500 per second)
answer time (us): p50 62.2  p99 106.1  max 235.7
result:     BALANCED for 10 s, largest tilt 1.1 degrees</pre>
<div class="note"><strong>What is real and what is simulated.</strong> The pole and cart are a physics model stepped in real time by a high-priority thread inside the same QNX program (<code>bench/src/bin/balance.rs</code>). The policy network, <code>/dev/tract</code>, the scheduling and every timing are real. The commands reach 500 a second, not 1,000, because the controller sleeps between commands. Timings are from QEMU on a cloud VM.</div>

<h2>What that means for a machine</h2>
<p>A robot arm following a moving part acts on an answer that is one round trip old. The gap that opens is the part's speed times that delay.</p>
<div data-viz="robot"></div>

<div class="note"><strong>Limits.</strong> One request is served at a time, and the server keeps one result, so this version suits one client per model. All timings are from QEMU on a cloud VM, not hardware.</div>
"""

BENCH = """
<p class="eyebrow">Benchmarks</p>
<h1>Latency and jitter</h1>
<p class="lede">For a real-time system, the average matters less than the worst case. The benchmark runs one inference thousands of times and reports the whole distribution.</p>

<h2>Method</h2>
<ul>
  <li>Model: a built-in multilayer perceptron, 64 inputs, two hidden layers of 256, 16 outputs, with fixed weights.</li>
  <li>10,000 timed runs after 1,000 warm-up runs, memory locked with <code>mlockall</code>, <code>SCHED_FIFO</code> priority 50.</li>
  <li>Host: Google Cloud <code>n2-standard-4</code> (4 virtual CPUs), Ubuntu 24.04.</li>
  <li>QNX 8.0 runs as a QEMU 8.2 guest on that host with KVM, 2 virtual CPUs, 1 GB of memory.</li>
  <li>Each row is the median of three runs, taken on 8 December 2026.</li>
</ul>

<h2>Results: small control-policy model</h2>
<p>All times in microseconds. Lower is better.</p>
<div class="table-scroll"><table>
  <thead><tr><th>System</th><th>min</th><th>p50</th><th>p99</th><th>p99.9</th><th>max</th><th>std dev</th></tr></thead>
  <tbody>
    <tr><td>QNX 8.0 guest (QEMU with KVM)</td><td class="num">12.95</td><td class="num">13.35</td><td class="num">46.21</td><td class="num">73.99</td><td class="num">225.13</td><td class="num">6.81</td></tr>
    <tr><td>Linux host (Ubuntu 24.04)</td><td class="num">9.21</td><td class="num">9.51</td><td class="num">19.36</td><td class="num">31.86</td><td class="num">54.72</td><td class="num">1.96</td></tr>
  </tbody>
</table></div>

<h2>See the spread</h2>
<p>Each row is one point in the distribution: the fastest run, the typical run (p50), then the slow tail. Dots far to the right are the slow outliers a real-time system has to plan for. Drag the deadline to see which system would keep it.</p>
<div data-viz="samples"></div>
<p>The chart shows one further run of 10,000 samples per system, taken the same day; its percentiles differ slightly from the medians in the table.</p>

<h2>Under load: default scheduling against real-time priority</h2>
<p>This is the reason to run inference on a real-time OS. Four busy threads keep both CPUs of the QNX guest at 100%. The network then runs twice: once with default scheduling, once at real-time priority (<code>SCHED_FIFO</code> 50). The deadline is 100 microseconds.</p>
<div data-viz="samples" data-set="load"></div>
<div class="table-scroll"><table>
  <thead><tr><th>QNX 8.0 guest, CPUs busy</th><th>p50</th><th>p99.9</th><th>worst run</th><th>missed 100 µs deadline</th></tr></thead>
  <tbody>
    <tr><td>Default scheduling</td><td class="num">13.75 µs</td><td class="num">7,174 µs</td><td class="num">7,369 µs</td><td class="num">827 of 200,000</td></tr>
    <tr><td><code>SCHED_FIFO</code> priority 50</td><td class="num">13.44 µs</td><td class="num">66 µs</td><td class="num">346 µs</td><td class="num">28 of 200,000</td></tr>
  </tbody>
</table></div>
<p>Median of three runs of 200,000 inferences each; the chart shows a separate run of 10,000. With default scheduling the inference thread shares the CPUs with the busy threads, and about one run in 240 waits several milliseconds for its turn. At real-time priority QNX runs it first: the slow tail shrinks about 100 times and the worst run about 20 times. The typical run does not change at all.</p>
<p>The few remaining misses with <code>SCHED_FIFO</code> match the idle measurements, so they are most likely the hypervisor pausing the guest, which no guest OS can prevent.</p>
<pre>scripts/run-qemu.sh --iters 200000 --warmup 1000 --mlock --deadline 100 --hog 4            # default
scripts/run-qemu.sh --iters 200000 --warmup 1000 --mlock --deadline 100 --hog 4 --fifo 50  # real-time</pre>

<h2>Through /dev/tract: priority follows the client</h2>
<p>The same small model served by the <code>tractd</code> resource manager, called from a separate client process with both CPUs busy. 5,000 requests per client, median of three runs. See <a href="tutorial/06-service.html">step 6</a>.</p>
<div class="table-scroll"><table>
  <thead><tr><th>Client, CPUs busy</th><th>Server ran at</th><th>Round trip p50</th><th>p99</th><th>worst</th></tr></thead>
  <tbody>
    <tr><td>Default priority (10)</td><td class="num">priority 10</td><td class="num">13,000 µs</td><td class="num">21,032 µs</td><td class="num">25,009 µs</td></tr>
    <tr><td><code>SCHED_FIFO</code> priority 50</td><td class="num">priority 50</td><td class="num">21.9 µs</td><td class="num">129 µs</td><td class="num">341 µs</td></tr>
  </tbody>
</table></div>
<h3>Control: is it really priority inheritance?</h3>
<p>The table above compares two clients at different priorities, so on its own it does not prove the server inherited anything. The control runs the same server code on a channel created with <code>_NTO_CHF_FIXED_PRIORITY</code>, where the server thread keeps its own priority 10. The client is at <code>SCHED_FIFO</code> 50 and sends one request every millisecond. The load runs at <code>SCHED_FIFO</code> 30, between the two, busy 8 ms of every 10 ms on both CPUs. Three runs of 5,000 requests each:</p>
<div class="table-scroll"><table>
  <thead><tr><th>Channel</th><th>Server ran at</th><th>Requests over 1 ms</th><th>p99</th><th>Worst</th></tr></thead>
  <tbody>
    <tr><td>Inherits the client's priority (<code>/dev/tract</code>)</td><td class="num">priority 50</td><td class="num">0 of 5,000 in every run</td><td class="num">208 to 290 µs</td><td class="num">337 to 380 µs</td></tr>
    <tr><td>Fixed priority (<code>tractd --fixed-priority</code>)</td><td class="num">priority 10</td><td class="num">501 of 5,000 in every run</td><td class="num">7.2 to 8.0 ms</td><td class="num">7.7 to 8.2 ms</td></tr>
  </tbody>
</table></div>
<p>On the fixed-priority channel the server cannot run while the priority 30 load is busy, so one request in every 10 ms waits for the load to pause. With inheritance the server runs at 50, above the load, and no request waits. This is priority inversion, and the channel flag is the only difference.</p>
<p>A second control keeps the load at the default priority, like the table above. There the fixed-priority server still answers in 21 µs at the median, because QNX hands the CPU straight to it, but its worst answers take 8 to 15 ms against 0.3 ms with inheritance. Raw logs: <code>results/service-control-qnx-x86_64-{1,2,3}.log</code>.</p>


<h2>Closed loop: balancing a pole through /dev/tract</h2>
<p>Latency tables are abstract. This is the same effect with a consequence. A cart balances a 3 cm pole; left alone, a pole that short tips over in about a twentieth of a second. Every motor command is an answer from a small policy network (4 inputs, two hidden layers of 32, trained to imitate an LQR controller) served by <code>tractd</code>.</p>
<div data-viz="balance"></div>
<div class="table-scroll"><table>
  <thead><tr><th>Controller</th><th class="num">Answer time (p50)</th><th class="num">Commands per second</th><th>Result</th></tr></thead>
  <tbody>
    <tr><td>Default priority, CPUs idle</td><td class="num">150 to 166 µs</td><td class="num">500</td><td>Balanced 10 s, 3 of 3 runs</td></tr>
    <tr><td>Default priority, CPUs busy</td><td class="num">13 to 14 ms</td><td class="num">71 to 73</td><td>Fell after 0.75 s, 0.29 s, 1.67 s</td></tr>
    <tr><td><code>SCHED_FIFO</code> 50, CPUs busy</td><td class="num">48 to 65 µs</td><td class="num">500</td><td>Balanced 10 s, 3 of 3 runs</td></tr>
  </tbody>
</table></div>
<p>Three runs each, 10 seconds per run. The network, the server and the load are identical in the last two rows. Only the controller's priority differs, and QNX hands that priority to the server with each request.</p>
<pre>scripts/run-balance.sh
--- controller at default priority, CPUs idle
controller: priority 10, 0 busy threads in the background
commands:   5001 in 10.00 s (500 per second)
answer time (us): p50 166.1  p99 250.3  max 462.1
result:     BALANCED for 10 s, largest tilt 1.1 degrees
--- controller at default priority, CPUs busy
controller: priority 10, 4 busy threads in the background
commands:   73 in 1.03 s (71 per second)
answer time (us): p50 13997.0  p99 19980.1  max 21988.0
result:     FELL after 0.75 s
--- controller at SCHED_FIFO 50, CPUs busy
controller: priority 50, 4 busy threads in the background
commands:   5005 in 10.00 s (500 per second)
answer time (us): p50 62.2  p99 106.1  max 235.7
result:     BALANCED for 10 s, largest tilt 1.1 degrees</pre>
<div class="note"><strong>What is real and what is simulated.</strong> The pole and cart are a physics model stepped in real time by a high-priority thread inside the same QNX program (<code>bench/src/bin/balance.rs</code>). The policy network, <code>/dev/tract</code>, the scheduling and every timing are real. The commands reach 500 a second, not 1,000, because the controller sleeps between commands. Timings are from QEMU on a cloud VM.</div>

<h2>A real model: MobileNetV2</h2>
<p>Image classification, 224 × 224 input, 324 nodes after optimisation, single thread, 300 timed runs. Times in milliseconds.</p>
<div class="table-scroll"><table>
  <thead><tr><th>System</th><th>min</th><th>p50</th><th>p99</th><th>max</th><th>std dev</th></tr></thead>
  <tbody>
    <tr><td>QNX 8.0 guest (QEMU with KVM)</td><td class="num">80.72</td><td class="num">85.24</td><td class="num">97.29</td><td class="num">103.03</td><td class="num">3.60</td></tr>
    <tr><td>Linux host</td><td class="num">38.79</td><td class="num">40.45</td><td class="num">45.20</td><td class="num">47.70</td><td class="num">1.33</td></tr>
  </tbody>
</table></div>
<p>Both systems return the same top-5 classes with the same scores. The 2.1 times gap on this model is larger than on the small one and is not yet explained; see <a href="tutorial/04-classify.html">step 4</a>.</p>

<h3>All runs of the small model</h3>
<div class="table-scroll"><table>
  <thead><tr><th>System</th><th>run</th><th>min</th><th>p50</th><th>p99</th><th>p99.9</th><th>max</th><th>std dev</th></tr></thead>
  <tbody>
    <tr><td>QNX 8.0 guest</td><td>1</td><td class="num">13.02</td><td class="num">13.56</td><td class="num">136.68</td><td class="num">170.22</td><td class="num">225.13</td><td class="num">15.37</td></tr>
    <tr><td>QNX 8.0 guest</td><td>2</td><td class="num">12.86</td><td class="num">13.35</td><td class="num">46.21</td><td class="num">73.99</td><td class="num">193.35</td><td class="num">5.40</td></tr>
    <tr><td>QNX 8.0 guest</td><td>3</td><td class="num">12.95</td><td class="num">13.28</td><td class="num">45.48</td><td class="num">67.14</td><td class="num">323.12</td><td class="num">6.81</td></tr>
    <tr><td>Linux host</td><td>1</td><td class="num">9.34</td><td class="num">9.64</td><td class="num">19.84</td><td class="num">30.60</td><td class="num">54.72</td><td class="num">1.96</td></tr>
    <tr><td>Linux host</td><td>2</td><td class="num">9.11</td><td class="num">9.44</td><td class="num">19.36</td><td class="num">31.86</td><td class="num">39.00</td><td class="num">1.91</td></tr>
    <tr><td>Linux host</td><td>3</td><td class="num">9.21</td><td class="num">9.51</td><td class="num">19.02</td><td class="num">32.78</td><td class="num">141.08</td><td class="num">2.41</td></tr>
  </tbody>
</table></div>

<div class="note"><strong>This is not a fair race, and it is not meant to be.</strong> QNX runs as a guest inside a cloud virtual machine, so it pays for two layers of virtualization; the Linux row runs one layer down, directly on the cloud VM. The tail (p99 and max) of the QNX row is mostly the hypervisor pausing the guest. What the numbers do show: tract runs correctly on QNX 8.0, and the typical inference takes 13 microseconds even here. Bare-metal QNX numbers would need real hardware.</div>

<h2>Correctness: tract's own tests, run on QNX</h2>
<p>Timing means little if the answers are wrong. tract ships 5,816 unit tests across the seven crates the port uses. They were cross-compiled for <code>x86_64-pc-qnx</code> and run inside the QNX 8.0 guest. The same tests built for <code>aarch64-unknown-qnx</code> (5,361 there, because fewer processor-specific kernels exist) ran in the emulated ARM guest: 5,355 passed, none failed, 6 ignored upstream. Log: <code>results/tract-tests-qnx-aarch64.log</code>.</p>
<div class="table-scroll"><table>
  <thead><tr><th>Crate</th><th class="num">Passed</th><th class="num">Failed</th><th class="num">Ignored</th></tr></thead>
  <tbody>
    <tr><td><code>tract-data</code></td><td class="num">213</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><code>tract-linalg</code></td><td class="num">5,025</td><td class="num">0</td><td class="num">3</td></tr>
    <tr><td><code>tract-core</code></td><td class="num">413</td><td class="num">0</td><td class="num">3</td></tr>
    <tr><td><code>tract-hir</code></td><td class="num">70</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><code>tract-nnef</code></td><td class="num">49</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><code>tract-onnx-opl</code></td><td class="num">0</td><td class="num">0</td><td class="num">1</td></tr>
    <tr><td><code>tract-onnx</code></td><td class="num">39</td><td class="num">0</td><td class="num">0</td></tr>
    <tr><td><strong>Total</strong></td><td class="num"><strong>5,809</strong></td><td class="num"><strong>0</strong></td><td class="num"><strong>7</strong></td></tr>
  </tbody>
</table></div>
<p>The seven ignored tests are marked <code>#[ignore]</code> in tract's own source, so they are skipped on every system. The full output is in the repository as <code>results/tract-tests-qnx-x86_64.log</code>.</p>
<p>Two things the test image needed that the benchmark image does not: a RAM disk, because the tests create directories and symlinks in <code>/tmp</code> and QNX's default <code>/dev/shmem</code> holds only flat files; and QNX patches for three test-only crates (<code>getrandom 0.3</code>, <code>rustix</code>, <code>wait-timeout</code>), kept in <code>patches/tests/</code>.</p>
<pre>scripts/build-tests.sh     # clone tract v0.23.11, patch, cross-compile the tests
scripts/run-tests.sh       # boot QNX with a RAM disk and run all seven test programs</pre>

<h2>Run it yourself</h2>
<pre>scripts/run-qemu.sh --iters 10000 --warmup 1000 --mlock --fifo 50</pre>
<p>Add <code>--model file.onnx</code> to benchmark your own ONNX model (the file must be added to the boot image).</p>
"""


def _demote(html, title):
    """Turn a former stand-alone page into a section of the setup page."""
    import re
    html = re.sub(r'<p class="eyebrow">.*?</p>\s*', '', html, count=1)
    html = re.sub(r'<h1>.*?</h1>', '', html, count=1)
    html = html.replace('<h3>', '<h4>').replace('</h3>', '</h4>').replace('<h2>', '<h3>').replace('</h2>', '</h3>')
    html = html.replace('<p class="lede">', '<p>', 1)
    return f'<h2>{title}</h2>\n' + html.strip() + '\n'


PAGES["01-setup.html"] = (
    '<p class="eyebrow">Step 1</p>\n<h1>Set up the toolchain</h1>\n'
    '<p class="lede">Three things: the QNX SDK, a Rust nightly that knows the QNX 8.0 targets, and a first program to prove the two work together. If you already build Rust for QNX, skip to step 2.</p>\n'
    + _demote(PAGES.pop("01-host.html"), "A. Install QNX SDP 8.0")
    + _demote(PAGES.pop("02-rust.html"), "B. Install Rust for QNX")
    + _demote(PAGES.pop("03-hello.html"), "C. Build a first QNX binary")
)
PAGES["02-port.html"] = PAGES.pop("04-port.html")
PAGES["03-boot.html"] = PAGES.pop("05-run.html")


def top(prefix, current):
    def link(href, label, key):
        cur = ' aria-current="page"' if key == current else ""
        return f'<a href="{prefix}{href}"{cur}>{label}</a>'
    return f"""<header class="top"><div class="top-inner">
  <a class="brand" href="{prefix}index.html">tract<span>-qnx</span></a>
  <nav>
    {link("index.html", "The port", "port")}
    {link("tutorial/index.html", "Tutorial", "tutorial")}
    {link("benchmarks.html", "Benchmarks", "bench")}
    <a href="https://github.com/sonos/tract">Upstream tract</a>
    <a class="gh" href="https://github.com/YCrydev/tract-qnx">GitHub</a>
  </nav>
</div></header>"""


FOOT = '<footer>tract-qnx is MIT licensed. tract is by Sonos, under MIT or Apache-2.0. QNX is a trademark of BlackBerry Limited; this project is not affiliated with BlackBerry.</footer>'


def page(title, prefix, current, body):
    return f"""<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · tract-qnx</title>
<link rel="stylesheet" href="{prefix}style.css?v=23">
</head>
<body>
{top(prefix, current)}
<div class="wrap">
{body}
</div>
{FOOT}
<script src="{prefix}data/samples.js"></script>
<script src="{prefix}data/load.js"></script>
<script src="{prefix}data/balance.js"></script>
<script src="{prefix}viz.js?v=23"></script>
</body>
</html>
"""


def balance_data():
    """docs/data/balance.js from results/balance-qnx-x86_64-1.log (5 ms steps: cart x in m, tilt in rad)."""
    import json
    log = DOCS.parent / "results" / "balance-qnx-x86_64-1.log"
    if not log.exists():
        return
    runs, cur, in_csv = [], None, False
    for line in log.read_text(errors="replace").splitlines():
        if line.startswith("--- "):
            cur = {"title": line[4:], "rows": []}; runs.append(cur); continue
        if cur is None:
            continue
        if line.startswith("CSV_BEGIN"): in_csv = True; continue
        if line.startswith("CSV_END"): in_csv = False; continue
        if in_csv:
            _, x, th, _ = line.split(",")
            cur["rows"].append([round(float(x), 4), round(float(th), 4)])
        for key in ("commands", "answer time (us)", "result"):
            if line.startswith(key + ":"):
                cur[key.split(" ")[0]] = line.split(":", 1)[1].strip()
    (DOCS / "data" / "balance.js").write_text("window.TRACT_BALANCE = " + json.dumps(runs, separators=(",", ":")) + ";\n")

def main():
    out = DOCS / "tutorial"
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob("*.html"):
        old.unlink()
    for i, (fname, label) in enumerate(STEPS):
        items = "\n".join(
            f'    <li{" class=\"done\"" if 0 < k < i else ""}><a href="{f}"{" aria-current=\"page\"" if f == fname else ""}>{l}</a></li>'
            for k, (f, l) in enumerate(STEPS)
        )
        prev_ = f'<a href="{STEPS[i-1][0]}"><small>Previous</small>{STEPS[i-1][1]}</a>' if i else "<span></span>"
        next_ = (f'<a class="next" href="{STEPS[i+1][0]}"><small>Next · step {i+1}</small>{STEPS[i+1][1]}</a>'
                 if i + 1 < len(STEPS) else "<span></span>")
        body = f"""<div class="layout">
  <aside class="side"><h4>Tutorial · {i} of {len(STEPS)-1}</h4><div class="bar"><i style="width:{round(100*i/(len(STEPS)-1))}%"></i></div><ol start="0">
{items}
  </ol></aside>
  <main>
{PAGES[fname].strip()}
    <div class="pager">{prev_}{next_}</div>
  </main>
</div>"""
        (out / fname).write_text(page(label, "../", "tutorial", body))
    (DOCS / "benchmarks.html").write_text(
        page("Benchmarks", "", "bench", f'<main style="padding-top:40px;max-width:820px">{BENCH.strip()}</main>'))
    balance_data()
    (DOCS / ".nojekyll").write_text("")
    print("wrote", len(STEPS), "tutorial pages + benchmarks.html")


if __name__ == "__main__":
    main()
