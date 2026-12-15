// Animated explainers for the tract-qnx site. No dependencies.
// Each one mounts on <div data-viz="name"></div>.
(function () {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const el = (tag, cls, html) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html != null) n.innerHTML = html;
    return n;
  };
  const sleep = (ms) => new Promise((r) => setTimeout(r, reduced ? 0 : ms));

  // ---------------------------------------------------------------- pipeline
  const STAGES = [
    { t: "Rust code", s: "tract + benchmark", d: "122 crates of ordinary Rust. Nothing in it is written for QNX, apart from two small patches.", c: "bench/src/main.rs", href: "02-port.html" },
    { t: "Compile", s: "cargo -Zbuild-std", d: "Cargo compiles the program and Rust's own standard library for QNX, because no prebuilt one exists for this target.", c: "cargo build --release -Zbuild-std=std,panic_abort --target x86_64-pc-qnx", href: "01-setup.html" },
    { t: "Link", s: "qcc from the SDP", d: "Rust hands the pieces to qcc, the QNX compiler driver, which links them against QNX's C library.", c: "qcc -Vgcc_ntox86_64_cxx ...", href: "02-port.html" },
    { t: "QNX binary", s: "27 MB executable", d: "The result asks for the QNX program loader, not the Linux one. That is how you know the cross-compile worked.", c: "interpreter /usr/lib/ldqnx-64.so.2", href: "01-setup.html" },
    { t: "Boot image", s: "mkifs", d: "The binary, the QNX kernel and a startup script are packed into one bootable file.", c: "mkifs bench.build ifs.bin", href: "03-boot.html" },
    { t: "Boot QNX", s: "QEMU + KVM", d: "QEMU starts a virtual PC straight from that file. QNX is up in a couple of seconds.", c: "qemu-system-x86_64 -enable-kvm -kernel ifs.bin", href: "03-boot.html" },
    { t: "Inference", s: "a real classifier", d: "MobileNetV2 looks at a photo and names what is in it, then runs again and again at real-time priority to measure how steady it is.", c: "74.4%  [652] military uniform", href: "04-classify.html" },
  ];
  function pipeline(root) {
    const base = root.dataset.base || "";
    const wrap = el("div", "vz vz-pipe");
    const track = el("ol", "vz-track");
    const cap = el("div", "vz-cap");
    const ctl = el("button", "vz-btn", "Pause");
    ctl.type = "button";
    let i = 0, playing = !reduced, timer;
    STAGES.forEach((st, k) => {
      const li = el("li");
      const b = el("button", "vz-stage", `<span class="vz-n">${k + 1}</span><span class="vz-t">${st.t}</span><span class="vz-s">${st.s}</span>`);
      b.type = "button";
      b.addEventListener("click", () => { show(k); stop(); });
      li.append(b);
      track.append(li);
    });
    function show(k) {
      i = k;
      [...track.children].forEach((li, n) => {
        li.classList.toggle("on", n === k);
        li.classList.toggle("done", n < k);
        li.firstChild.setAttribute("aria-pressed", n === k);
      });
      const st = STAGES[k];
      cap.innerHTML = `<p><strong>${st.t}.</strong> ${st.d}</p><pre>${st.c}</pre><a href="${base}${st.href}">Open this step in the tutorial →</a>`;
    }
    function stop() { playing = false; clearInterval(timer); ctl.textContent = "Play"; }
    function play() { playing = true; ctl.textContent = "Pause"; timer = setInterval(() => show((i + 1) % STAGES.length), 3200); }
    ctl.addEventListener("click", () => (playing ? stop() : play()));
    wrap.append(track, cap, ctl);
    root.append(wrap);
    show(0);
    if (playing) play(); else ctl.textContent = "Play";
  }

  // --------------------------------------------------------------- silent bug
  function bug(root) {
    const N = 6;
    const wrap = el("div", "vz vz-bug");
    wrap.innerHTML = `
      <div class="vz-tabs" role="group" aria-label="Choose version">
        <button type="button" class="vz-btn" data-m="before">Before the patch</button>
        <button type="button" class="vz-btn" data-m="after">After the patch</button>
      </div>
      <div class="vz-cols">
        <div class="vz-col"><h5>1. Kernels announce themselves</h5><div class="vz-chips src"></div><small>each kernel calls <code>inventory::submit!</code></small></div>
        <div class="vz-col"><h5>2. Is this system on the list?</h5><pre class="vz-gate"></pre><small>building for <code>target_os = "qnx"</code></small></div>
        <div class="vz-col"><h5>3. Registry when the program starts</h5><div class="vz-chips reg"></div><small class="vz-count"></small></div>
      </div>
      <pre class="vz-out" aria-live="polite"></pre>`;
    root.append(wrap);
    const src = wrap.querySelector(".src"), reg = wrap.querySelector(".reg");
    const gate = wrap.querySelector(".vz-gate"), out = wrap.querySelector(".vz-out"), count = wrap.querySelector(".vz-count");
    let run = 0;
    async function go(mode) {
      const me = ++run;
      wrap.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === mode));
      src.innerHTML = ""; reg.innerHTML = ""; out.textContent = ""; out.className = "vz-out";
      for (let k = 0; k < N; k++) src.append(el("span", "vz-chip", "matmul kernel"));
      gate.innerHTML = `target_os = "netbsd",\ntarget_os = "nto",\n` +
        (mode === "after" ? `<mark>target_os = "qnx",</mark>\n` : `<span class="vz-miss">              ← "qnx" is missing</span>\n`) +
        `target_os = "openbsd",`;
      count.textContent = "0 kernels";
      await sleep(500);
      for (let k = 0; k < N; k++) {
        if (me !== run) return;
        const chip = src.children[k];
        chip.classList.add("go");
        await sleep(260);
        if (mode === "after") {
          reg.append(el("span", "vz-chip in", "matmul kernel"));
          count.textContent = `${k + 1} kernel${k ? "s" : ""}`;
        } else {
          chip.classList.add("lost");
        }
        await sleep(160);
      }
      if (me !== run) return;
      if (mode === "after") {
        out.textContent = "os:      qnx x86_64\nlatency (us):\n  p50         13.14";
        out.classList.add("good");
      } else {
        count.textContent = "0 kernels. Nothing was registered.";
        out.textContent = 'Error: running pass codegen\n    0: codegen node #18 "fc0" EinSumMatMul\n    1: Condition failed: `suitable.len() > 0` (0 vs 0)';
        out.classList.add("bad");
      }
    }
    wrap.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => go(b.dataset.m)));
    go("before");
  }

  // ------------------------------------------------------------------- boot
  const BOOT = [
    [0, "$ qemu-system-x86_64 -enable-kvm -kernel ifs.bin"],
    [1, "non UEFI or UEFI+CSM boot"],
    [1, "ACPI table not found (0x4746434d)"],
    [1, "overriding mask for controller 2, vector_base 0"],
    [2, "qcrypto: loading configuration file '/proc/boot/qcrypto.conf'"],
    [2, "qcrypto: 'openssl-3' plugin loaded"],
    [2, "QNX localhost 8.0.0 2026/10/30-09:10:05EDT x86pc x86_64"],
    [3, "tract-qnx: QNX 8.0 is up, starting benchmark"],
    [3, "mlockall: ok"],
    [3, "sched: SCHED_FIFO priority 50"],
    [3, "os:      qnx x86_64"],
    [3, "iters:   10000 (after 1000 warmup)"],
    [3, "latency (us):"],
    [3, "  min         12.74"],
    [3, "  p50         13.14"],
    [3, "  p99         46.45"],
  ];
  const LAYERS = [
    ["QEMU", "A virtual PC loads the boot image"],
    ["QNX startup and kernel", "startup-x86 hands over to procnto"],
    ["Drivers and services", "serial port, then the random service"],
    ["tract-qnx-bench", "the Rust program runs"],
  ];
  function boot(root) {
    const wrap = el("div", "vz vz-boot");
    const stack = el("ol", "vz-stack");
    LAYERS.forEach(([t, s]) => stack.append(el("li", "", `<strong>${t}</strong><span>${s}</span>`)));
    const term = el("pre", "vz-term");
    term.setAttribute("aria-label", "Serial output from QNX");
    const btn = el("button", "vz-btn", "Replay");
    btn.type = "button";
    wrap.append(stack, term, btn);
    root.append(wrap);
    let run = 0;
    async function go() {
      const me = ++run;
      term.textContent = "";
      [...stack.children].forEach((li) => (li.className = ""));
      for (const [layer, line] of BOOT) {
        if (me !== run) return;
        [...stack.children].forEach((li, n) => { li.classList.toggle("on", n === layer); if (n < layer) li.classList.add("done"); });
        term.textContent += line + "\n";
        term.scrollTop = term.scrollHeight;
        await sleep(layer === 3 ? 320 : 650);
      }
    }
    btn.addEventListener("click", go);
    // start when scrolled into view
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); go(); } }, { threshold: 0.4 });
      io.observe(wrap);
    } else go();
  }

  // ---------------------------------------------------------------- latency
  // Median of three runs, microseconds. Same figures as the table on the page.
  const Q = [["min", null], ["p50", 50], ["p99", 99], ["p99.9", 99.9], ["max", 100]];
  const DATA = { qnx: [12.95, 13.35, 46.21, 73.99, 225.13] };
  const NAMES = { qnx: "QNX 8.0 guest" };
  function latency(root) {
    const W = 720, H = 300, L = 64, R = 24, T = 34, B = 44, lo = 5, hi = 500;
    const x = (v) => L + ((Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (W - L - R);
    const y = (r) => T + 22 + r * ((H - T - B - 22) / (Q.length - 1));
    const wrap = el("div", "vz vz-lat");
    let svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Latency by percentile for the QNX 8.0 guest, logarithmic scale">`;
    [5, 10, 20, 50, 100, 200, 500].forEach((t) => {
      svg += `<line class="grid" x1="${x(t)}" x2="${x(t)}" y1="${T}" y2="${H - B}"/><text class="tick" x="${x(t)}" y="${H - B + 18}" text-anchor="middle">${t}</text>`;
    });
    svg += `<text class="tick" x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">microseconds per inference (log scale)</text>`;
    Q.forEach(([name], r) => {
      svg += `<text class="row" x="${L - 12}" y="${y(r) + 4}" text-anchor="end">${name}</text>`;
      ["qnx"].forEach((k) => {
        svg += `<circle class="dot ${k}" cx="${x(DATA[k][r])}" cy="${y(r)}" r="6"/>`;
        svg += `<circle class="hit" cx="${x(DATA[k][r])}" cy="${y(r)}" r="14" tabindex="0" data-tip="${NAMES[k]} · ${name}: ${DATA[k][r].toFixed(2)} µs"/>`;
      });
    });
    svg += `<g class="dl"><line x1="0" x2="0" y1="${T - 6}" y2="${H - B}"/><text y="${T - 12}" text-anchor="middle">deadline</text></g></svg>`;
    wrap.innerHTML = `
      <div class="vz-legend"><span><i class="sw qnx"></i>QNX 8.0 guest (QEMU with KVM)</span></div>
      <div class="vz-plot">${svg}<div class="vz-tip" hidden></div></div>
      <label class="vz-slider">Your deadline: <output></output>
        <input type="range" min="0" max="1000" value="560" aria-label="Deadline in microseconds"></label>
      <div class="vz-verdict" aria-live="polite"></div>`;
    root.append(wrap);
    const tip = wrap.querySelector(".vz-tip"), plot = wrap.querySelector(".vz-plot");
    wrap.querySelectorAll(".hit").forEach((h) => {
      const on = () => {
        tip.textContent = h.dataset.tip; tip.hidden = false;
        const p = plot.getBoundingClientRect(), c = h.getBoundingClientRect();
        tip.style.left = Math.min(Math.max(c.left - p.left + c.width / 2, 90), p.width - 90) + "px";
        tip.style.top = c.top - p.top - 8 + "px";
      };
      const off = () => (tip.hidden = true);
      h.addEventListener("pointerenter", on); h.addEventListener("focus", on);
      h.addEventListener("pointerleave", off); h.addEventListener("blur", off);
    });
    const range = wrap.querySelector("input"), outp = wrap.querySelector("output");
    const dl = wrap.querySelector(".dl"), verdict = wrap.querySelector(".vz-verdict");
    function meets(vals, d) {
      let best = -1;
      vals.forEach((v, r) => { if (v <= d) best = r; });
      if (best === 4) return ["ok", "every run finished in time"];
      if (best >= 1) return ["part", `at least ${Q[best][1]}% of runs finished in time, but not all`];
      if (best === 0) return ["bad", "fewer than half of the runs finished in time"];
      return ["bad", "no run finished in time"];
    }
    function update() {
      const d = Math.exp(Math.log(8) + (range.value / 1000) * (Math.log(400) - Math.log(8)));
      const shown = d < 20 ? d.toFixed(1) : Math.round(d);
      outp.textContent = `${shown} µs`;
      dl.setAttribute("transform", `translate(${x(d)},0)`);
      verdict.innerHTML = ["qnx"].map((k) => {
        const [cls, txt] = meets(DATA[k], d);
        return `<p class="${cls}"><i class="sw ${k}"></i><strong>${NAMES[k]}:</strong> ${txt}.</p>`;
      }).join("");
    }
    range.addEventListener("input", update);
    update();
  }

  // ---------------------------------------------------------------- samples
  // Every one of the 10,000 measured runs per system, drawn as it "arrives".
  function samples(root) {
    const SET = root.dataset.set === "load"
      ? { D: window.TRACT_LOAD, keys: ["def", "fifo"], col: { def: "--s-linux", fifo: "--s-qnx" }, short: { def: "Default", fifo: "FIFO" },
          names: { def: "Default scheduling, CPUs busy", fifo: "SCHED_FIFO priority 50, CPUs busy" }, lo: 5, hi: 20000, dmin: 20, dmax: 10000, start: 100 }
      : { D: window.TRACT_SAMPLES, keys: ["qnx"], col: { qnx: "--s-qnx" }, short: { qnx: "QNX" },
          names: { qnx: "QNX 8.0 guest (QEMU with KVM)" }, lo: 5, hi: 500, dmin: 8, dmax: 400, start: 61 };
    const D = SET.D;
    if (!D) return SET.keys[0] === "qnx" ? latency(root) : undefined;
    const KEYS = SET.keys, N = D[KEYS[0]].length;
    const sorted = {};
    KEYS.forEach((k) => (sorted[k] = [...D[k]].sort((a, b) => a - b)));
    const fmt = (v) => (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + " ms" : (v < 20 ? v.toFixed(1) : Math.round(v)) + " µs");
    const startPos = Math.round(1000 * (Math.log(SET.start) - Math.log(SET.dmin)) / (Math.log(SET.dmax) - Math.log(SET.dmin)));
    const wrap = el("div", "vz vz-samp");
    wrap.innerHTML = `
      <div class="vz-legend">${KEYS.map((k) => `<span><i class="sw" style="background:var(${SET.col[k]})"></i>${SET.names[k]}</span>`).join("")}
        <span class="vz-count" aria-live="off"></span></div>
      <div class="vz-plot"><canvas></canvas><div class="vz-tip" hidden></div></div>
      <label class="vz-slider">Your deadline: <output></output>
        <input type="range" min="0" max="1000" value="${startPos}" aria-label="Deadline in microseconds"></label>
      <div class="vz-verdict" aria-live="polite"></div>
      <button type="button" class="vz-btn">Replay</button>`;
    root.append(wrap);
    const cv = wrap.querySelector("canvas"), ctx = cv.getContext("2d");
    const tip = wrap.querySelector(".vz-tip"), count = wrap.querySelector(".vz-count");
    const range = wrap.querySelector("input"), outp = wrap.querySelector("output"), verdict = wrap.querySelector(".vz-verdict");
    const lo = SET.lo, hi = SET.hi, L = 12, R = 12, T = 26, B = 34;
    let W = 0, H = 0, shown = 0, raf = 0, deadline = 60;
    const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const x = (v) => L + ((Math.log(Math.min(Math.max(v, lo), hi)) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (W - L - R);
    const inv = (px) => Math.exp(Math.log(lo) + ((px - L) / (W - L - R)) * (Math.log(hi) - Math.log(lo)));
    const rnd = (i) => { const t = Math.sin(i * 12.9898) * 43758.5453; return t - Math.floor(t); };
    function size() {
      const dpr = window.devicePixelRatio || 1;
      W = cv.clientWidth; H = W < 520 ? 300 : 340;
      cv.style.height = H + "px"; cv.width = W * dpr; cv.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function draw() {
      ctx.clearRect(0, 0, W, H);
      const muted = css("--muted"), line = css("--line"), ink = css("--ink");
      ctx.font = "12px ui-sans-serif, system-ui, sans-serif"; ctx.textAlign = "center";
      (hi > 500 ? [10, 100, 1000, 10000] : [5, 10, 20, 50, 100, 200, 500]).forEach((t) => {
        ctx.strokeStyle = line; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(x(t), T); ctx.lineTo(x(t), H - B); ctx.stroke();
        ctx.fillStyle = muted; ctx.fillText(t >= 1000 ? t / 1000 + " ms" : t + " µs", x(t), H - B + 16);
      });
      const laneH = (H - T - B) / 2;
      KEYS.forEach((k, li) => {
        const cy = T + laneH * li + laneH / 2, col = css(SET.col[k]);
        ctx.fillStyle = col;
        const arr = D[k];
        for (let i = 0; i < shown && i < arr.length; i++) {
          const late = arr[i] > deadline;
          ctx.globalAlpha = late ? 0.95 : 0.28;
          const yy = cy + (rnd(i + li * 7919) - 0.5) * (laneH - 18);
          ctx.beginPath(); ctx.arc(x(arr[i]), yy, late ? 2.6 : 1.7, 0, 6.2832); ctx.fill();
        }
        ctx.globalAlpha = 1;
      });
      ctx.strokeStyle = ink; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]);
      ctx.beginPath(); ctx.moveTo(x(deadline), T - 8); ctx.lineTo(x(deadline), H - B); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = ink; ctx.font = "600 12px ui-sans-serif, system-ui, sans-serif";
      ctx.fillText("deadline", Math.min(Math.max(x(deadline), 32), W - 32), T - 12);
    }
    const under = (k, d) => { const a = sorted[k]; let l = 0, h = a.length; while (l < h) { const m = (l + h) >> 1; a[m] <= d ? (l = m + 1) : (h = m); } return l; };
    function update() {
      deadline = Math.exp(Math.log(SET.dmin) + (range.value / 1000) * (Math.log(SET.dmax) - Math.log(SET.dmin)));
      outp.textContent = fmt(deadline);
      verdict.innerHTML = KEYS.map((k) => {
        const n = sorted[k].length, ok = under(k, deadline), late = n - ok;
        const cls = late === 0 ? "ok" : late / n < 0.5 ? "part" : "bad";
        const txt = late === 0 ? `all ${n.toLocaleString()} runs finished in time` : `${late.toLocaleString()} of ${n.toLocaleString()} runs were late (${(100 * ok / n).toFixed(2)}% in time)`;
        return `<p class="${cls}"><i class="sw" style="background:var(${SET.col[k]})"></i><strong>${SET.names[k]}:</strong> ${txt}.</p>`;
      }).join("");
      draw();
    }
    function play() {
      cancelAnimationFrame(raf);
      shown = reduced ? N : 0;
      const step = () => {
        shown = Math.min(shown + 70, N);
        count.textContent = `${shown.toLocaleString()} of ${N.toLocaleString()} runs drawn`;
        draw();
        if (shown < N) raf = requestAnimationFrame(step);
      };
      step();
    }
    cv.addEventListener("pointermove", (e) => {
      const r = cv.getBoundingClientRect(), v = inv(e.clientX - r.left);
      tip.hidden = false;
      tip.innerHTML = `${fmt(v)} or faster: ` + KEYS.map((k) => `${SET.short[k]} ${(100 * under(k, v) / N).toFixed(2)}%`).join(" · ");
      tip.style.left = Math.min(Math.max(e.clientX - r.left, 150), r.width - 150) + "px";
      tip.style.top = "22px";
    });
    cv.addEventListener("pointerleave", () => (tip.hidden = true));
    range.addEventListener("input", update);
    wrap.querySelector(".vz-btn").addEventListener("click", play);
    addEventListener("resize", () => { size(); draw(); });
    size(); update();
    if ("IntersectionObserver" in window) {
      const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); play(); } }, { threshold: 0.3 });
      io.observe(wrap);
    } else play();
  }

  // ------------------------------------------------------------------ net3d
  // The image travelling through MobileNetV2, in 3D. Shapes are the real
  // feature-map sizes; the result is what the model printed on QNX.
  const NET = [
    ["Input picture", "224 × 224 pixels, 3 colours", 224, 3],
    ["First convolution", "112 × 112, 32 channels", 112, 32],
    ["Bottleneck blocks", "56 × 56, 24 channels", 56, 24],
    ["Bottleneck blocks", "28 × 28, 32 channels", 28, 32],
    ["Bottleneck blocks", "14 × 14, 96 channels", 14, 96],
    ["Bottleneck blocks", "7 × 7, 320 channels", 7, 320],
    ["Pooling", "one vector of 1,280 numbers", 1, 1280],
    ["Classifier", "1,000 class scores", 0, 1000],
  ];
  const TOP5 = [["military uniform", 74.4], ["suit", 8.1], ["bow tie", 4.0], ["Windsor tie", 1.9], ["jersey, T-shirt", 1.3]];
  function loadThree() {
    if (window.THREE) return Promise.resolve();
    return new Promise((res, rej) => {
      const sc = document.createElement("script");
      sc.src = "https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js";
      sc.onload = res; sc.onerror = rej; document.head.append(sc);
    });
  }
  function net3d(root) {
    const base = root.dataset.assets || "";
    const wrap = el("div", "vz vz-net");
    wrap.innerHTML = `
      <div class="vz-stage3d"><div class="vz-fallback"><img src="${base}assets/grace_hopper.jpg" alt="Test photo: Grace Hopper in naval uniform" width="160" height="188"></div></div>
      <div class="vz-netside">
        <p class="vz-now"><strong></strong><span></span></p>
        <ol class="vz-top5">${TOP5.map(([n, p]) => `<li><span>${n}</span><i style="--w:${p}%"></i><b>${p.toFixed(1)}%</b></li>`).join("")}</ol>
        <small>Real output of MobileNetV2 on QNX 8.0 in QEMU: 324 layers after optimisation, about 85 ms per picture there. Drag to rotate.</small>
      </div>`;
    root.append(wrap);
    const stage = wrap.querySelector(".vz-stage3d"), now = wrap.querySelector(".vz-now"), top5 = wrap.querySelector(".vz-top5");
    const setNow = (i) => { now.firstChild.textContent = NET[i][0]; now.lastChild.textContent = NET[i][1]; };
    setNow(0);
    loadThree().then(() => {
      const T3 = window.THREE;
      let renderer;
      try { renderer = new T3.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { top5.classList.add("show"); return; }
      stage.querySelector(".vz-fallback").remove();
      stage.append(renderer.domElement);
      const scene = new T3.Scene(), cam = new T3.PerspectiveCamera(32, 2, 0.1, 100), g = new T3.Group();
      scene.add(g);
      const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
      const accent = new T3.Color(css("--s-qnx") || "#f47230"), cool = new T3.Color(css("--s-linux") || "#257de0");
      const boxes = [];
      let xPos = 0;
      NET.forEach(([, , sp, ch], i) => {
        const last = i === NET.length - 1;
        const side = last ? 0.14 : 0.28 + 1.9 * Math.pow(sp / 224, 0.62);
        const h = last ? 2.1 : side;
        const depth = i === 0 ? 0.03 : 0.07 * Math.log2(ch);
        xPos += depth / 2;
        const geo = new T3.BoxGeometry(depth, h, side);
        const mat = new T3.MeshBasicMaterial({ color: last ? cool : accent, transparent: true, opacity: 0.14, depthWrite: false });
        const mesh = new T3.Mesh(geo, mat);
        mesh.position.x = xPos;
        mesh.add(new T3.LineSegments(new T3.EdgesGeometry(geo), new T3.LineBasicMaterial({ color: last ? cool : accent, transparent: true, opacity: 0.85 })));
        g.add(mesh); boxes.push(mesh);
        xPos += depth / 2 + 0.42;
      });
      const span = xPos - 0.42;
      g.children.forEach((m) => (m.position.x -= span / 2));
      const tex = new T3.TextureLoader().load(base + "assets/grace_hopper.jpg");
      const pic = new T3.Mesh(new T3.PlaneGeometry(2.18, 2.18), new T3.MeshBasicMaterial({ map: tex, side: T3.DoubleSide }));
      pic.rotation.y = -Math.PI / 2; pic.position.x = boxes[0].position.x - 0.03; g.add(pic);
      const pulse = new T3.Mesh(new T3.PlaneGeometry(2.4, 2.4), new T3.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.22, side: T3.DoubleSide, depthWrite: false }));
      pulse.rotation.y = Math.PI / 2; g.add(pulse);
      let rotY = -0.62, rotX = 0.16, drag = null, visible = true, t0 = performance.now();
      function fit() {
        const w = stage.clientWidth, h = Math.max(260, Math.min(380, w * 0.7));
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(w, h, false); renderer.domElement.style.width = "100%"; renderer.domElement.style.height = h + "px";
        cam.aspect = w / h; cam.position.set(0, 0, w < 480 ? 8.4 : 7.3); cam.updateProjectionMatrix();
      }
      const el3 = renderer.domElement;
      el3.style.touchAction = "pan-y"; el3.style.cursor = "grab";
      el3.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY, rotY, rotX]; el3.setPointerCapture(e.pointerId); });
      el3.addEventListener("pointermove", (e) => { if (drag) { rotY = drag[2] + (e.clientX - drag[0]) * 0.008; rotX = Math.max(-0.6, Math.min(0.7, drag[3] + (e.clientY - drag[1]) * 0.006)); } });
      el3.addEventListener("pointerup", () => (drag = null));
      const CYCLE = 6500;
      function frame(t) {
        if (visible) requestAnimationFrame(frame);
        const ph = reduced ? 0.999 : ((t - t0) % CYCLE) / CYCLE;
        const travel = Math.min(ph / 0.72, 1);               // pulse crosses the network, then holds
        const px = -span / 2 + travel * span;
        pulse.position.x = px; pulse.material.opacity = travel < 1 ? 0.22 : 0;
        const sc = 1 - 0.86 * travel; pulse.scale.set(sc, sc, 1);
        let cur = 0;
        boxes.forEach((b, i) => {
          const d = Math.abs(b.position.x - px);
          b.material.opacity = 0.12 + 0.5 * Math.max(0, 1 - d / 0.7) + (travel >= 1 && i === boxes.length - 1 ? 0.5 : 0);
          if (b.position.x <= px + 0.05) cur = i;
        });
        setNow(cur);
        top5.classList.toggle("show", travel >= 1);
        g.rotation.y = rotY + (drag || reduced ? 0 : Math.sin(t / 2600) * 0.16);
        g.rotation.x = rotX;
        renderer.render(scene, cam);
      }
      fit(); addEventListener("resize", fit);
      if ("IntersectionObserver" in window) {
        new IntersectionObserver((es) => { const v = es.some((e) => e.isIntersecting); if (v && !visible) { visible = true; requestAnimationFrame(frame); } else visible = v; }).observe(wrap);
      }
      requestAnimationFrame(frame);
    }).catch(() => top5.classList.add("show"));
  }

  // ----------------------------------------------------------------- studio
  // Shared 3D stage for the machine models: lights, soft shadows, a floor
  // that catches them, drag-to-orbit, and a few materials.
  function studio(stage, wrap, opt) {
    const T3 = window.THREE;
    let renderer;
    try { renderer = new T3.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { stage.textContent = "3D view needs WebGL."; return null; }
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = T3.PCFSoftShadowMap;
    renderer.outputEncoding = T3.sRGBEncoding; renderer.toneMapping = T3.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
    stage.append(renderer.domElement);
    const css = (v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
    const dark = true;   // the site is dark only
    const lin = (c) => (c instanceof T3.Color ? c : new T3.Color(c).convertSRGBToLinear());   // colours are given in sRGB
    const C = { orange: lin(css("--s-qnx") || "#f47230"), blue: lin(css("--s-linux") || "#257de0"), grey: lin(css("--muted") || "#888") };
    const scene = new T3.Scene(), cam = new T3.PerspectiveCamera(32, 2, 0.1, 100);
    scene.add(new T3.HemisphereLight(0xffffff, dark ? 0x2a2f36 : 0xc9c2b4, dark ? 0.7 : 0.85));
    const sun = new T3.DirectionalLight(0xffffff, 1.15); sun.position.set(3, 5, 2.5); sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0006; sun.shadow.radius = 4;
    Object.assign(sun.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 12 });
    scene.add(sun);
    const rim = new T3.DirectionalLight(C.blue, 0.3); rim.position.set(-3, 2, -3); scene.add(rim);
    const fill = new T3.DirectionalLight(0xffffff, 0.3); fill.position.set(-2, 1.5, 4); scene.add(fill);
    const floor = new T3.Mesh(new T3.CircleGeometry(2.8, 64), new T3.ShadowMaterial({ opacity: dark ? 0.5 : 0.24 }));
    floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
    const grid = new T3.GridHelper(5, 20, C.grey, C.grey); grid.material.transparent = true; grid.material.opacity = 0.16; grid.position.y = 0.002; scene.add(grid);
    const std = (o) => { o.color = lin(o.color); if (o.emissive != null) o.emissive = lin(o.emissive); return new T3.MeshStandardMaterial(o); };
    const M = {
      paint: (c) => std({ color: c, metalness: 0.2, roughness: 0.42 }),
      steel: std({ color: dark ? 0xaab2bb : 0xb9c0c8, metalness: 0.45, roughness: 0.3 }),
      dark: std({ color: dark ? 0x3a4149 : 0x2f353c, metalness: 0.3, roughness: 0.55 }),
      rubber: std({ color: 0x1c2025, metalness: 0, roughness: 0.92 }),
      glow: (c, k) => std({ color: c, emissive: c, emissiveIntensity: k == null ? 0.9 : k, roughness: 0.4 }),
    };
    const add = (geo, mat, parent, x, y, z) => { const m = new T3.Mesh(geo, mat); m.position.set(x || 0, y || 0, z || 0); m.castShadow = m.receiveShadow = true; (parent || scene).add(m); return m; };
    const G = {
      box: (w, h, d) => new T3.BoxGeometry(w, h, d),
      cyl: (r1, r2, h, n) => new T3.CylinderGeometry(r2, r1, h, n || 32),                                   // upright, r1 at the bottom
      cylX: (r1, r2, len, n) => { const g = new T3.CylinderGeometry(r2, r1, len, n || 32); g.rotateZ(-Math.PI / 2); return g; },  // along x, r1 at -x
      cylZ: (r, len, n) => { const g = new T3.CylinderGeometry(r, r, len, n || 32); g.rotateX(Math.PI / 2); return g; },
    };
    const look = new T3.Vector3(); let az = 0, elv = 0, dist = 5, drag = null;
    const setView = (p, l) => { look.set(l[0], l[1], l[2]); const d = new T3.Vector3(p[0] - l[0], p[1] - l[1], p[2] - l[2]); dist = d.length(); elv = Math.asin(d.y / dist); az = Math.atan2(d.x, d.z); };
    const el3 = renderer.domElement; el3.style.touchAction = "pan-y"; el3.style.cursor = "grab";
    el3.addEventListener("pointerdown", (e) => { drag = [e.clientX, e.clientY, az, elv]; el3.setPointerCapture(e.pointerId); });
    el3.addEventListener("pointermove", (e) => { if (drag) { az = drag[2] - (e.clientX - drag[0]) * 0.008; elv = Math.max(0.08, Math.min(1.3, drag[3] + (e.clientY - drag[1]) * 0.006)); } });
    el3.addEventListener("pointerup", () => (drag = null));
    function fit() {
      const w = stage.clientWidth, h = opt && opt.tall ? stage.clientHeight : Math.max(280, Math.min(420, w * 0.72));
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h, false); el3.style.width = "100%"; el3.style.height = h + "px";
      cam.aspect = w / h; cam.updateProjectionMatrix();
    }
    function start(step) {
      let last = performance.now(), visible = true;
      function frame(t) {
        if (visible) requestAnimationFrame(frame);
        const dt = reduced ? 0 : Math.max(0, Math.min((t - last) / 1000, 0.05)); last = t;
        step(dt, t);
        const a = az + (drag || reduced ? 0 : Math.sin(t / 3800) * 0.14), ce = Math.cos(elv);
        cam.position.set(look.x + dist * ce * Math.sin(a), look.y + dist * Math.sin(elv), look.z + dist * ce * Math.cos(a));
        cam.lookAt(look); renderer.render(scene, cam);
      }
      fit(); addEventListener("resize", fit);
      if ("IntersectionObserver" in window) {
        new IntersectionObserver((es) => { const v = es.some((e) => e.isIntersecting); if (v && !visible) { visible = true; last = performance.now(); requestAnimationFrame(frame); } else visible = v; }).observe(wrap);
      }
      requestAnimationFrame(frame);
    }
    return { T3, scene, cam, M, C, G, add, setView, start };
  }

  // ------------------------------------------------------------------ robot
  // A robot arm following a moving target, with the answer from /dev/tract
  // arriving after a delay. The delays are the two round-trip times measured
  // on QNX under CPU load; the gap they cause is speed x delay.
  function robot(root) {
    const MODES = [
      { k: "rt", name: "Real-time client", delay: 22e-6, label: "22 µs per answer" },
      { k: "def", name: "Default priority", delay: 13e-3, label: "13 ms per answer" },
    ];
    const wrap = el("div", "vz vz-robot");
    wrap.innerHTML = `
      <div class="vz-stage3d"></div>
      <div class="vz-netside">
        <div class="vz-tabs">${MODES.map((m) => `<button type="button" class="vz-btn" data-m="${m.k}">${m.name}</button>`).join("")}</div>
        <p class="vz-now"><strong></strong><span></span></p>
        <label class="vz-slider">Target speed: <output></output>
          <input type="range" min="1" max="30" value="10" aria-label="Target speed in decimetres per second"></label>
        <p class="vz-gap">Gap between gripper and target: <b></b></p>
        <small>Illustration. The two delays are measured on QNX 8.0 with the CPUs busy. The gap is speed × delay; on screen it is drawn 15 times larger so it is visible. Drag to look around.</small>
      </div>`;
    root.append(wrap);
    const stage = wrap.querySelector(".vz-stage3d"), now = wrap.querySelector(".vz-now");
    const range = wrap.querySelector("input"), spd = wrap.querySelector("output"), gapEl = wrap.querySelector(".vz-gap b");
    let mode = MODES[0], speed = 1;
    const fmtGap = (m) => (m < 1e-3 ? (m * 1e6).toFixed(0) + " µm" : (m * 1e3).toFixed(1) + " mm");
    function ui() {
      speed = range.value / 10;
      spd.textContent = speed.toFixed(1) + " m/s";
      now.firstChild.textContent = mode.name; now.lastChild.textContent = mode.label;
      gapEl.textContent = fmtGap(speed * mode.delay);
      wrap.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === mode.k));
    }
    wrap.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => { mode = MODES.find((m) => m.k === b.dataset.m); ui(); }));
    range.addEventListener("input", ui);
    ui();
    loadThree().then(() => {
      const st = studio(stage, wrap); if (!st) return;
      const { T3, scene, M, C, G, add } = st;
      st.setView([2.7, 2.0, 3.2], [0, 0.62, 0]);
      const paint = M.paint(C.orange);
      const L1 = 0.9, L2 = 0.8, H = 0.5;
      // pedestal and column
      add(G.cyl(0.38, 0.34, 0.08, 48), M.dark, scene, 0, 0.04, 0);
      for (let i = 0; i < 8; i++) add(G.cyl(0.022, 0.022, 0.03, 10), M.steel, scene, 0.31 * Math.cos(i * Math.PI / 4), 0.09, 0.31 * Math.sin(i * Math.PI / 4));
      add(G.cyl(0.26, 0.2, H - 0.3, 40), paint, scene, 0, 0.08 + (H - 0.3) / 2, 0);
      const yaw = new T3.Group(); yaw.position.y = H; scene.add(yaw);
      add(G.cyl(0.21, 0.21, 0.07, 40), M.dark, yaw, 0, -0.185, 0);
      [-0.19, 0.19].forEach((z) => add(G.box(0.22, 0.3, 0.04), M.dark, yaw, 0, -0.03, z));
      // shoulder joint, upper arm
      const shoulder = new T3.Group(); yaw.add(shoulder);
      add(G.cylZ(0.14, 0.34), paint, shoulder);
      add(G.cylZ(0.085, 0.44), M.steel, shoulder);
      const beam = G.box(L1, 0.13, 0.15); beam.translate(L1 / 2, 0, 0); add(beam, paint, shoulder);
      add(G.cylX(0.018, 0.018, L1 * 0.72, 10), M.rubber, shoulder, L1 / 2, 0.082, 0.03);
      // elbow joint, forearm, wrist and gripper (finger tips end at x = L2)
      const elbow = new T3.Group(); elbow.position.x = L1; shoulder.add(elbow);
      add(G.cylZ(0.115, 0.27), M.dark, elbow);
      add(G.cylZ(0.07, 0.31), M.steel, elbow);
      add(G.cylX(0.075, 0.05, L2 - 0.22), paint, elbow, (L2 - 0.22) / 2 + 0.03, 0, 0);
      add(G.cylX(0.06, 0.06, 0.08), M.dark, elbow, L2 - 0.16, 0, 0);
      add(G.cylX(0.075, 0.075, 0.02), M.steel, elbow, L2 - 0.11, 0, 0);
      add(G.box(0.02, 0.06, 0.15), M.dark, elbow, L2 - 0.09, 0, 0);
      [-0.055, 0.055].forEach((z) => add(G.box(0.09, 0.024, 0.026), M.steel, elbow, L2 - 0.045, 0, z));
      const tip = new T3.Object3D(); tip.position.x = L2; elbow.add(tip);
      // the part it follows, riding a rail
      const R = 1.15, Y = 0.75, EX = 15;
      const rail = add(new T3.TorusGeometry(R, 0.014, 8, 120), M.steel, scene, 0, Y - 0.1, 0); rail.rotation.x = Math.PI / 2;
      for (let i = 0; i < 6; i++) add(G.cyl(0.012, 0.012, Y - 0.1, 8), M.dark, scene, R * Math.cos(i * Math.PI / 3 + 0.5), (Y - 0.1) / 2, R * Math.sin(i * Math.PI / 3 + 0.5));
      const part = new T3.Group(); scene.add(part);
      add(G.box(0.13, 0.07, 0.13), M.paint(C.blue), part, 0, -0.055, 0);
      add(new T3.SphereGeometry(0.032, 20, 14), M.glow(C.blue), part);
      const gapGeo = new T3.BufferGeometry(); gapGeo.setAttribute("position", new T3.BufferAttribute(new Float32Array(6), 3));
      scene.add(new T3.Line(gapGeo, new T3.LineBasicMaterial({ color: C.orange })));
      const tipW = new T3.Vector3();
      let ang = 0;
      st.start((dt) => {
        ang += (speed / R) * dt * 0.5;                               // drawn at half speed so it is easy to follow
        part.position.set(R * Math.cos(ang), Y, R * Math.sin(ang)); part.rotation.y = -ang;
        const lagAng = ang - (speed * mode.delay * EX) / R;          // where the arm aims: the target, one delay ago
        const tx = R * Math.cos(lagAng), tz = R * Math.sin(lagAng);
        yaw.rotation.y = -Math.atan2(tz, tx);
        const d = Math.hypot(tx, tz), dy = Y - H, dist = Math.min(Math.hypot(d, dy), L1 + L2 - 0.001);
        const a2 = Math.acos((dist * dist - L1 * L1 - L2 * L2) / (2 * L1 * L2));
        const a1 = Math.atan2(dy, d) + Math.atan2(L2 * Math.sin(a2), L1 + L2 * Math.cos(a2));
        shoulder.rotation.z = a1; elbow.rotation.z = -a2;
        scene.updateMatrixWorld(); tip.getWorldPosition(tipW);
        const g = gapGeo.attributes.position.array;
        g[0] = tipW.x; g[1] = tipW.y; g[2] = tipW.z; g[3] = part.position.x; g[4] = Y; g[5] = part.position.z;
        gapGeo.attributes.position.needsUpdate = true;
      });
    }).catch(() => { stage.textContent = "3D view could not load."; });
  }

  // --------------------------------------------------------------- machines
  // Two more machines that depend on the answer arriving on time. Same two
  // measured delays as the robot arm. Positions are drawn to scale; time is
  // slowed down so the eye can follow.
  function machines(root) {
    const MODES = [
      { k: "rt", name: "Real-time client", delay: 22e-6, label: "22 µs per answer" },
      { k: "def", name: "Default priority", delay: 13e-3, label: "13 ms per answer" },
    ];
    const KINDS = [
      { k: "belt", name: "Sorting line", lab: "Belt speed", min: 5, max: 40, val: 30, conv: (v) => v / 10, unit: " m/s", dec: 1,
        note: "A camera spots a bad part and a kicker pushes it off the belt. The kick lands one answer late. Parts are 40 mm long; positions are to scale, time is slowed 80 times." },
      { k: "motor", name: "Motor guard", lab: "Motor speed", min: 5, max: 120, val: 60, conv: (v) => v * 100, unit: " rpm", dec: 0,
        note: "A network watches vibration and cuts power when a bearing starts to fail. The shaft keeps turning until the answer arrives. Shown in slow motion." },
    ];
    const wrap = el("div", "vz vz-robot vz-mach");
    wrap.innerHTML = `
      <div><div class="vz-tabs">${KINDS.map((m) => `<button type="button" class="vz-btn" data-kind="${m.k}">${m.name}</button>`).join("")}</div>
        <div class="vz-stage3d"></div></div>
      <div class="vz-netside">
        <div class="vz-tabs">${MODES.map((m) => `<button type="button" class="vz-btn" data-m="${m.k}">${m.name}</button>`).join("")}</div>
        <p class="vz-now"><strong></strong><span></span></p>
        <label class="vz-slider"><span></span>: <output></output>
          <input type="range" aria-label="Machine speed"></label>
        <p class="vz-gap"><span></span><b></b><em></em></p>
        <small></small>
      </div>`;
    root.append(wrap);
    const stage = wrap.querySelector(".vz-stage3d"), now = wrap.querySelector(".vz-now");
    const range = wrap.querySelector("input"), lab = wrap.querySelector(".vz-slider span"), out = wrap.querySelector("output");
    const gap = wrap.querySelector(".vz-gap"), note = wrap.querySelector("small");
    let mode = MODES[0], kind = KINDS[0], val = kind.conv(kind.val);
    const setKind = (k) => { kind = k; range.min = k.min; range.max = k.max; range.value = k.val; lab.textContent = k.lab; note.textContent = "Illustration. " + k.note + " Both delays are measured on QNX 8.0 with the CPUs busy."; ui(); };
    function ui() {
      val = kind.conv(+range.value);
      out.textContent = val.toLocaleString("en", { minimumFractionDigits: kind.dec, maximumFractionDigits: kind.dec }) + kind.unit;
      now.firstChild.textContent = mode.name; now.lastChild.textContent = mode.label;
      const [a, b, c] = gap.children;
      if (kind.k === "belt") {
        const mm = val * mode.delay * 1000;
        a.textContent = "Kick lands off centre by: ";
        b.textContent = mm < 1 ? (mm * 1000).toFixed(0) + " µm" : mm.toFixed(1) + " mm";
        c.textContent = mm < 10 ? "Bad part pushed off cleanly." : mm < 28 ? "Part is clipped off centre." : "Kick misses: the bad part stays on the line.";
      } else {
        const turns = (val / 60) * mode.delay;
        a.textContent = "Shaft turns after the fault: ";
        b.textContent = turns < 0.1 ? (turns * 360).toFixed(1) + "°" : turns.toFixed(2) + " turns";
        c.textContent = turns < 0.1 ? "Power is cut almost at once." : "The damaged bearing keeps grinding.";
      }
      wrap.querySelectorAll("[data-m]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.m === mode.k));
      wrap.querySelectorAll("[data-kind]").forEach((x) => x.setAttribute("aria-pressed", x.dataset.kind === kind.k));
    }
    wrap.querySelectorAll("[data-m]").forEach((x) => x.addEventListener("click", () => { mode = MODES.find((m) => m.k === x.dataset.m); ui(); }));
    wrap.querySelectorAll("[data-kind]").forEach((x) => x.addEventListener("click", () => setKind(KINDS.find((m) => m.k === x.dataset.kind))));
    range.addEventListener("input", ui);
    setKind(kind);
    loadThree().then(() => {
      const st = studio(stage, wrap); if (!st) return;
      const { T3, scene, M, C, G, add } = st;
      const paint = M.paint(C.orange), bluePaint = M.paint(C.blue);

      // --- sorting line: 1 unit = 0.2 m, so a 40 mm part is 0.2 wide
      const belt = new T3.Group(); scene.add(belt);
      add(G.box(3.4, 0.1, 0.62), M.dark, belt, 0, 0.47, 0);
      const cv = document.createElement("canvas"); cv.width = 64; cv.height = 8;
      const cx = cv.getContext("2d"); cx.fillStyle = "#1d2126"; cx.fillRect(0, 0, 64, 8); cx.fillStyle = "#39414b"; cx.fillRect(0, 0, 5, 8);
      const tex = new T3.CanvasTexture(cv); tex.wrapS = T3.RepeatWrapping; tex.encoding = T3.sRGBEncoding; tex.repeat.set(17, 1);
      const top = add(new T3.PlaneGeometry(3.4, 0.52), new T3.MeshStandardMaterial({ map: tex, roughness: 0.9 }), belt, 0, 0.522, 0); top.rotation.x = -Math.PI / 2; top.castShadow = false;
      [-0.3, 0.3].forEach((z) => add(G.box(3.4, 0.05, 0.03), M.steel, belt, 0, 0.545, z));
      [-1.7, 1.7].forEach((x) => add(G.cylZ(0.06, 0.6), M.steel, belt, x, 0.47, 0));
      [-1.4, 1.4].forEach((x) => [-0.26, 0.26].forEach((z) => { add(G.box(0.06, 0.42, 0.06), M.steel, belt, x, 0.21, z); add(G.cyl(0.06, 0.06, 0.02, 16), M.dark, belt, x, 0.01, z); }));
      [-0.46, 0.46].forEach((z) => add(G.box(0.06, 1.38, 0.06), paint, belt, 0, 0.69, z));
      add(G.box(0.06, 0.06, 0.98), paint, belt, 0, 1.38, 0);
      add(G.box(0.2, 0.14, 0.15), M.dark, belt, 0, 1.28, 0);
      add(G.cyl(0.055, 0.045, 0.08, 24), M.steel, belt, 0, 1.17, 0);
      const led = add(new T3.TorusGeometry(0.062, 0.01, 8, 32), M.glow(C.blue), belt, 0, 1.13, 0); led.rotation.x = Math.PI / 2; led.castShadow = false;
      const cone = new T3.Mesh(new T3.ConeGeometry(0.3, 0.6, 4, 1, true), new T3.MeshBasicMaterial({ color: C.blue, transparent: true, opacity: 0.13, side: T3.DoubleSide, depthWrite: false, blending: T3.AdditiveBlending }));
      cone.position.y = 0.83; cone.rotation.y = Math.PI / 4; belt.add(cone);
      add(G.box(0.14, 0.52, 0.08), M.dark, belt, 0, 0.3, -0.84);
      add(G.cylZ(0.05, 0.34), M.steel, belt, 0, 0.6, -0.66);
      const ram = new T3.Group(); belt.add(ram);
      add(G.cylZ(0.018, 0.5, 12), M.steel, ram, 0, 0.6, -0.25);
      add(G.box(0.1, 0.13, 0.025), paint, ram, 0, 0.6, 0);
      const bin = new T3.Group(); bin.position.set(0.15, 0, 0.7); belt.add(bin);
      add(G.box(0.62, 0.02, 0.42), bluePaint, bin, 0, 0.01, 0);
      [-0.3, 0.3].forEach((x) => add(G.box(0.02, 0.3, 0.42), bluePaint, bin, x, 0.15, 0));
      [-0.2, 0.2].forEach((z) => add(G.box(0.62, 0.3, 0.02), bluePaint, bin, 0, 0.15, z));
      const parts = [], goodMat = M.paint(0xd9dde2), PY = 0.595;
      for (let i = 0; i < 5; i++) {
        const bad = i % 2 === 0, m = add(G.box(0.2, 0.14, 0.2), bad ? bluePaint : goodMat, belt);
        parts.push({ m, bad, x: -2.3 + i * 0.8, fired: false, hit: false, z: 0, y: PY });
      }
      let pushT = 9;
      function beltFrame(dt) {
        const v = val * 5 / 80, off = val * mode.delay * 5;      // units per second on screen; kick offset to scale
        tex.offset.x -= (v * dt) / 0.2;
        parts.forEach((p) => {
          p.x += v * dt;
          if (p.x > 1.7) { p.x -= 4; p.fired = p.hit = false; p.z = 0; p.y = PY; p.m.rotation.set(0, 0, 0); }
          if (p.bad && !p.fired && p.x >= off) { p.fired = true; pushT = 0; p.hit = off <= 0.14; p.kx = p.x; }
          if (p.hit) {
            p.z = Math.min(p.z + 2.4 * dt, 0.7);
            if (p.z >= 0.42) { p.y = Math.max(p.y - 2.2 * dt, 0.1); p.m.rotation.x += 4 * dt * (p.y > 0.1); }
            if (off > 0.05 && p.y > 0.1) p.m.rotation.y += 5 * dt;
            p.m.position.set(p.kx, p.y, p.z);
          } else p.m.position.set(p.x, PY, 0);
        });
        pushT += dt;
        const ext = pushT < 0.12 ? pushT / 0.12 : pushT < 0.3 ? 1 : Math.max(0, 1 - (pushT - 0.3) / 0.25);
        ram.position.z = -0.36 + 0.46 * ext;
      }

      // --- motor guard
      const motor = new T3.Group(); scene.add(motor);
      const SY = 0.62;
      add(G.box(2.0, 0.06, 0.9), M.dark, motor, 0, 0.03, 0);
      [-0.3, 0.3].forEach((z) => add(G.box(0.9, 0.12, 0.12), M.steel, motor, -0.4, 0.12, z));
      add(G.cylX(0.42, 0.42, 1.0, 48), paint, motor, -0.4, SY, 0);
      for (let i = 0; i < 13; i++) add(G.cylX(0.455, 0.455, 0.022, 48), paint, motor, -0.82 + i * 0.07, SY, 0);
      add(G.cylX(0.43, 0.43, 0.16, 48), M.dark, motor, -0.98, SY, 0);
      add(G.cylX(0.42, 0.26, 0.16, 48), M.dark, motor, 0.18, SY, 0);
      add(G.box(0.32, 0.14, 0.26), M.dark, motor, -0.4, SY + 0.48, 0);
      add(G.cylZ(0.03, 0.1, 12), M.steel, motor, -0.4, SY + 0.48, 0.17);
      add(G.cylX(0.055, 0.055, 0.8, 20), M.steel, motor, 0.62, SY, 0);
      add(G.box(0.16, SY - 0.06, 0.3), M.dark, motor, 0.62, (SY + 0.06) / 2, 0);
      add(G.cylX(0.13, 0.13, 0.16), M.steel, motor, 0.62, SY, 0);
      const hot = M.glow(C.orange, 0);
      const ringH = add(new T3.TorusGeometry(0.105, 0.022, 10, 40), hot, motor, 0.705, SY, 0); ringH.rotation.y = Math.PI / 2;
      const sensMat = M.glow(C.blue, 0.9), sensor = add(G.box(0.08, 0.07, 0.08), sensMat, motor, 0.62, SY + 0.165, 0);
      const rotor = new T3.Group(); rotor.position.set(1.0, SY, 0); motor.add(rotor);
      const rimW = add(new T3.TorusGeometry(0.5, 0.045, 12, 64), M.dark, rotor); rimW.rotation.y = Math.PI / 2;
      add(G.cylX(0.12, 0.12, 0.14), M.steel, rotor);
      for (let i = 0; i < 5; i++) { const g = G.box(0.035, 0.42, 0.06); g.translate(0, 0.27, 0); const b = add(g, i ? M.steel : paint, rotor); b.rotation.x = (i * 2 * Math.PI) / 5; }
      const ARC = 96, arcPos = new Float32Array((ARC + 1) * 3);
      const arcGeo = new T3.BufferGeometry(); arcGeo.setAttribute("position", new T3.BufferAttribute(arcPos, 3));
      const arc = new T3.Line(arcGeo, new T3.LineBasicMaterial({ color: C.blue })); arc.position.set(1.08, SY, 0); motor.add(arc);
      let mAng = 0, mT = 0, faultAng = 0, coast = 0, left = 0;
      function drawArc(a) {
        const n = Math.max(1, Math.min(ARC, Math.ceil((Math.min(a, 2 * Math.PI) / (2 * Math.PI)) * ARC)));
        for (let i = 0; i <= n; i++) { const t = faultAng + (Math.min(a, 2 * Math.PI) * i) / n; arcPos[i * 3] = 0; arcPos[i * 3 + 1] = 0.6 * Math.cos(t); arcPos[i * 3 + 2] = 0.6 * Math.sin(t); }
        arcGeo.attributes.position.needsUpdate = true; arcGeo.setDrawRange(0, a > 0.004 ? n + 1 : 0);
      }
      function motorFrame(dt) {
        const w = 2.5 + (val / 12000) * 5;                        // slow-motion spin
        const before = mT; mT = (mT + dt) % 6;
        if (before < 2.6 && mT >= 2.6) { faultAng = mAng; coast = 0; left = Math.min((val / 60) * mode.delay, 4) * 2 * Math.PI; }
        if (mT < before) { coast = 0; left = 0; drawArc(0); }
        if (mT < 2.6) mAng += w * dt;
        else if (left > 0) { const d = Math.min(w * dt, left); mAng += d; left -= d; coast += d; drawArc(coast); }
        rotor.rotation.x = mAng;
        const alarm = mT >= 2.6;
        hot.emissiveIntensity = alarm ? (left > 0 ? 1.6 + 0.8 * Math.sin(mT * 30) : 0.5) : 0;
        sensMat.color.copy(alarm ? C.orange : C.blue); sensMat.emissive.copy(alarm ? C.orange : C.blue);
        sensor.scale.setScalar(alarm && mT < 3.1 ? 1 + 0.5 * Math.sin((mT - 2.6) * 25) ** 2 : 1);
      }

      let shown = null;
      st.start((dt) => {
        const isBelt = kind.k === "belt";
        if (shown !== kind.k) {
          shown = kind.k; belt.visible = isBelt; motor.visible = !isBelt;
          if (isBelt) st.setView([2.7, 2.5, 3.8], [0, 0.6, 0]); else st.setView([3.1, 1.8, 3.0], [0.1, 0.6, 0]);
        }
        if (isBelt) beltFrame(dt); else motorFrame(dt);
      });
    }).catch(() => { stage.textContent = "3D view could not load."; });
  }

  // ------------------------------------------------------------------- duel
  // The opening scene. Replay of a run recorded on the Raspberry Pi 5
  // (results/pole-inheritance-qnx-rpi5.log): same controller, same network,
  // same load on all four cores. Only priority inheritance differs.
  function duel(root) {
    const D = window.TRACT_DUEL;
    if (!D) return;
    const stage = root.querySelector(".duel-stage"), cards = [...root.querySelectorAll(".duel-card")];
    const again = root.querySelector(".duel-again"), clock = root.querySelector(".duel-clock b");
    const loadNote = root.querySelector(".duel-load"), speedBox = root.querySelector(".duel-speed");
    const SLOW = 0.1, SLOW_UNTIL = 0.16;
    // Two recordings: the heavy load drops the pole without inheritance, the lighter one does not.
    const S = {
      heavy: { end: 2.6, U: 25, wait: ["0.11 ms", "44.7 ms"], again: "Drop it again", note: "with another program holding all four cores 45 of every 50 ms. Same result in 3 of 3 runs." },
      light: { end: 5, U: 8, wait: ["0.09 ms", "7.7 ms"], again: "Play again", note: "with another program holding all four cores 8 of every 10 ms. Both stayed up in 3 of 3 runs; without inheritance the pole tilted up to 5.6\u00b0, against 1.2\u00b0 with it. This is the first 5 seconds of run 2, with the cart's travel drawn at one third scale." },
    };
    let mode = "heavy", slow = true;
    loadThree().then(() => {
      const st = studio(stage, root, { tall: true }); if (!st) return;
      root.classList.add("live");
      const { T3, scene, M, C, G, add } = st;
      const narrow = () => stage.clientWidth < 620;
      const ok = new T3.Color("#4fd08b").convertSRGBToLinear(), bad = new T3.Color("#ff5a3c").convertSRGBToLinear();
      const robots = ["on", "off"].map((key, i) => {
        const run = D.heavy[key];
        const g = new T3.Group(); scene.add(g);
        const halo = M.glow(ok, 0.9), ring = new T3.Mesh(new T3.TorusGeometry(1.02, 0.018, 12, 90), halo);
        add(new T3.CylinderGeometry(1.0, 1.06, 0.1, 72), M.dark, g, 0, 0.05, 0);
        ring.rotation.x = Math.PI / 2; ring.position.y = 0.105; g.add(ring);
        const lamp = new T3.PointLight(ok, 0.9, 3.2, 2); lamp.position.set(0, 0.5, 0.9); g.add(lamp);
        // the robot: two wheels, a body, a face and a pole on its head
        const bot = new T3.Group(); bot.position.y = 0.1; g.add(bot);
        const shell = M.paint(0xe9edf0), face = M.paint(0x11161b);
        const body = add(G.box(0.5, 0.34, 0.36), shell, bot, 0, 0.35, 0);
        add(G.cylZ(0.17, 0.37, 40), shell, bot, -0.25, 0.35, 0); add(G.cylZ(0.17, 0.37, 40), shell, bot, 0.25, 0.35, 0);
        add(G.box(0.5, 0.2, 0.02), face, bot, 0, 0.36, 0.186);
        const eyeM = M.glow(ok, 1.3);
        const eyes = [-0.12, 0.12].map((x) => { const e = add(new T3.SphereGeometry(0.042, 20, 14), eyeM, bot, x, 0.37, 0.19); e.castShadow = false; return e; });
        const wheels = [-0.2, 0.2].map((x) => { const w = new T3.Group(); w.position.set(x, 0.14, 0); bot.add(w); add(G.cylZ(0.14, 0.44, 36), M.rubber, w); add(G.cylZ(0.07, 0.46, 24), M.steel, w); add(G.box(0.02, 0.2, 0.465), M.steel, w); return w; });
        add(G.cylZ(0.045, 0.2, 24), M.steel, bot, 0, 0.55, 0);
        const pole = new T3.Group(); pole.position.y = 0.55; bot.add(pole);
        const rod = G.cyl(0.026, 0.02, 0.95, 18); rod.translate(0, 0.475, 0); add(rod, M.steel, pole);
        const tip = add(new T3.SphereGeometry(0.085, 28, 20), M.glow(C.orange, 0.7), pole, 0, 0.98, 0);
        return { g, bot, body, pole, tip, eyes, eyeM, halo, lamp, wheels, run, i, down: false };
      });
      const place = () => {
        const n = narrow(), dx = n ? 1.08 : 1.75;
        robots.forEach((r, i) => r.g.position.set(i ? dx : -dx, 0, 0));
        st.setView(n ? [0, 1.45, 6.5] : [0, 1.25, 4.75], [0, 0.72, 0]);
      };
      place(); addEventListener("resize", place);
      let t = 0, hold = 0;
      const restart = () => { t = 0; hold = 0; robots.forEach((r) => { r.set = false; }); };
      again.onclick = restart;
      const apply = () => {
        const s = S[mode];
        robots.forEach((r, i) => { r.run = D[mode][i ? "off" : "on"]; });
        cards.forEach((c, i) => (c.querySelector("dd").textContent = s.wait[i]));
        again.textContent = s.again;
        if (loadNote) loadNote.textContent = s.note + (mode !== "heavy" ? "" : slow ? " The first moments play ten times slower." : " Played at real speed.");
        root.querySelectorAll("[data-load]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.load === mode)));
        root.querySelectorAll("[data-speed]").forEach((b) => b.setAttribute("aria-pressed", String((b.dataset.speed === "slow") === slow)));
        if (speedBox) speedBox.hidden = mode !== "heavy";
        restart(); if (reduced) t = s.end;
      };
      root.querySelectorAll("[data-load]").forEach((b) => (b.onclick = () => { mode = b.dataset.load; apply(); }));
      root.querySelectorAll("[data-speed]").forEach((b) => (b.onclick = () => { slow = b.dataset.speed === "slow"; apply(); }));
      apply();
      st.start((dt) => {
        const END = S[mode].end, U = S[mode].U;
        t = Math.min(END, t + dt * (mode === "heavy" && slow && t < SLOW_UNTIL ? SLOW : 1));
        if (t >= END) { hold += dt; if (hold > 3.2 && !reduced) restart(); }
        clock.textContent = t.toFixed(2) + " s";
        robots.forEach((r) => {
          const rows = r.run.rows, f = Math.min(t * 200, rows.length - 1), a = rows[Math.floor(f)], b = rows[Math.min(Math.floor(f) + 1, rows.length - 1)], k = f - Math.floor(f);
          const past = r.run.fell != null && t > (rows.length - 1) / 200;
          // After the recording stops at 86 degrees the pole is laid down the rest of the way.
          const th = past ? Math.sign(a[1]) * Math.min(1.72, Math.abs(rows[rows.length - 1][1]) + (t - (rows.length - 1) / 200) * 5) : a[1] + (b[1] - a[1]) * k;
          const x = Math.max(-0.4, Math.min(0.4, (a[0] + (b[0] - a[0]) * k) * U));
          r.bot.position.x = x; r.pole.rotation.z = -th; r.wheels.forEach((w) => (w.rotation.z = -x / 0.14));
          const down = r.run.fell != null && t >= r.run.fell;
          if (down !== r.down || !r.set) {
            r.set = true; r.down = down; const c = down ? bad : ok;
            [r.halo, r.eyeM].forEach((m) => { m.color.copy(c); m.emissive.copy(c); }); r.lamp.color.copy(c);
            r.eyes.forEach((e) => (e.scale.y = down ? 0.25 : 1));
            cards[r.i].classList.toggle("down", down);
            cards[r.i].querySelector("em").textContent = down ? `Fell after ${r.run.fell.toFixed(2)}\u00a0s` : r.run.fell != null ? "Waiting for an answer" : mode === "light" && r.i ? "Wobbling, still up" : "Balancing";
          }
        });
      });
    }).catch(() => {});
  }

  // ---------------------------------------------------------------- balance
  // Replay of a run recorded on QNX: a cart balancing a 3 cm pole, with every
  // motor command coming from the network behind /dev/tract. Two controllers,
  // same server, same CPU load; only the priority differs.
  function balance(root) {
    const D = window.TRACT_BALANCE;
    if (!D || D.length < 3) return;
    const RUNS = [{ d: D[1], name: "Default priority", cls: "linux" }, { d: D[2], name: "Real-time priority", cls: "qnx" }];
    const p50 = (r) => { const v = +/p50 ([\d.]+)/.exec(r.answer)[1]; return v >= 1000 ? (v / 1000).toFixed(0) + " ms" : v.toFixed(0) + " µs"; };
    const rate = (r) => /\((\d+) per second\)/.exec(r.commands)[1];
    const wrap = el("div", "vz vz-robot vz-bal");
    wrap.innerHTML = `
      <div class="vz-stage3d"></div>
      <div class="vz-netside">
        <div class="vz-tabs"><button type="button" class="vz-btn" data-r="0.25">Quarter speed</button><button type="button" class="vz-btn" data-r="1">Real time</button></div>
        <p class="vz-clock"><b>0.00 s</b></p>
        ${RUNS.map((r, i) => `<div class="vz-rig" data-i="${i}"><span class="vz-chip ${r.cls}"></span><div><strong>${r.name}</strong>
          <span>answer in ${p50(r.d)}, ${rate(r.d)} commands a second</span><em></em></div></div>`).join("")}
        <small>Recorded on QNX 8.0 in QEMU, CPUs busy in both runs. The pole and cart are simulated in real time on QNX; the network, <code>/dev/tract</code> and the timing are real. With idle CPUs the default-priority controller also balances. Drag to look around.</small>
      </div>`;
    root.append(wrap);
    const stage = wrap.querySelector(".vz-stage3d"), clock = wrap.querySelector(".vz-clock b");
    const notes = [...wrap.querySelectorAll(".vz-rig em")];
    let speed = 0.25, t = 0;
    const setSpeed = (v) => { speed = v; t = 0; wrap.querySelectorAll("[data-r]").forEach((b) => b.setAttribute("aria-pressed", +b.dataset.r === v)); };
    wrap.querySelectorAll("[data-r]").forEach((b) => b.addEventListener("click", () => setSpeed(+b.dataset.r)));
    setSpeed(0.25);
    const fellAt = RUNS.map((r) => { const m = /FELL after ([\d.]+)/.exec(r.d.result); return m ? +m[1] : null; });
    loadThree().then(() => {
      const st = studio(stage, wrap); if (!st) return;
      const { T3, scene, M, C, G, add } = st;
      st.setView([2.2, 1.7, 3.6], [0, 0.55, 0]);
      const U = 25;                                   // 1 unit = 4 cm, so the 3 cm pole is 0.75 tall
      const rigs = RUNS.map((r, i) => {
        const g = new T3.Group(); g.position.z = i ? 0.6 : -0.6; scene.add(g);
        add(G.box(3.4, 0.06, 0.3), M.dark, g, 0, 0.2, 0);
        add(G.box(3.4, 0.03, 0.05), M.steel, g, 0, 0.245, 0.09); add(G.box(3.4, 0.03, 0.05), M.steel, g, 0, 0.245, -0.09);
        [-1.6, 1.6].forEach((x) => { add(G.box(0.08, 0.26, 0.34), M.dark, g, x, 0.13, 0); add(G.box(0.05, 0.14, 0.3), M.steel, g, x * 1.02, 0.31, 0); });
        const cart = new T3.Group(); g.add(cart);
        const body = M.paint(i ? C.orange : C.blue);
        add(G.box(0.42, 0.16, 0.3), body, cart, 0, 0.37, 0);
        [-0.13, 0.13].forEach((x) => [-0.13, 0.13].forEach((z) => add(G.cylZ(0.05, 0.04, 20), M.rubber, cart, x, 0.3, z)));
        add(G.cylZ(0.035, 0.36, 20), M.steel, cart, 0, 0.47, 0);
        const pole = new T3.Group(); pole.position.y = 0.47; cart.add(pole);
        const rod = G.cyl(0.022, 0.022, 0.75, 16); rod.translate(0, 0.375, 0); add(rod, M.steel, pole);
        add(new T3.SphereGeometry(0.05, 20, 14), M.glow(i ? C.orange : C.blue, 0.6), pole, 0, 0.75, 0);
        return { cart, pole, rows: r.d.rows };
      });
      st.start((dt) => {
        t += dt * speed;
        if (t > (speed < 1 ? 2.5 : 10) + 0.4) t = 0;
        clock.textContent = Math.min(t, 10).toFixed(2) + " s";
        rigs.forEach((r, i) => {
          const f = Math.max(0, Math.min(t / 0.005, r.rows.length - 1)), a = r.rows[Math.floor(f)], b = r.rows[Math.min(Math.ceil(f), r.rows.length - 1)], k = f - Math.floor(f);
          r.cart.position.x = Math.max(-1.35, Math.min(1.35, (a[0] + (b[0] - a[0]) * k) * U));
          r.pole.rotation.z = -(a[1] + (b[1] - a[1]) * k);
          const deg = Math.abs((a[1] * 180) / Math.PI);
          notes[i].textContent = fellAt[i] != null && t >= fellAt[i] ? "Fell after " + fellAt[i].toFixed(2) + " s" : (deg < 5 ? "Balancing, tilt " : "Tipping over, tilt ") + deg.toFixed(1) + "°";
          notes[i].classList.toggle("bad", fellAt[i] != null && t >= fellAt[i]);
        });
      });
    }).catch(() => { stage.textContent = "3D view could not load."; });
  }

  // ------------------------------------------------------------------- tests
  // One square per upstream tract unit test, as run on QNX 8.0 (x86-64).
  const TESTS = [
    ["tract-data", 213, 0, "Tensors and data types", "#257de0"],
    ["tract-linalg", 5025, 3, "Maths kernels: matrix multiply, convolution, SIMD", "#f47230"],
    ["tract-core", 413, 3, "Operators and the model optimiser", "#1f9d6b"],
    ["tract-hir", 70, 0, "Shape and type inference", "#a05bd6"],
    ["tract-nnef", 49, 0, "NNEF model format", "#d6457f"],
    ["tract-onnx-opl", 0, 1, "Extra ONNX operators", "#8a8f98"],
    ["tract-onnx", 39, 0, "ONNX model loader", "#c79a00"],
  ];
  function tests(root) {
    const wrap = el("div", "vz vz-tests");
    const total = TESTS.reduce((a, t) => a + t[1] + t[2], 0);
    const passed = TESTS.reduce((a, t) => a + t[1], 0);
    wrap.innerHTML = `
      <div class="vz-thead"><p class="vz-tnow"></p><button type="button" class="vz-btn">Run again</button></div>
      <canvas aria-label="Grid of ${total.toLocaleString()} squares, one per test"></canvas>
      <div class="vz-tleg" role="group" aria-label="Crates"></div>
      <small>Every square is one of tract's own unit tests, run on QNX 8.0 in QEMU. Hover a square or press a crate. Grey squares are tests that tract itself marks as ignored.</small>`;
    root.append(wrap);
    const cv = wrap.querySelector("canvas"), ctx = cv.getContext("2d");
    const now = wrap.querySelector(".vz-tnow"), leg = wrap.querySelector(".vz-tleg");
    const owner = [];
    TESTS.forEach((t, i) => { for (let k = 0; k < t[1]; k++) owner.push(i); for (let k = 0; k < t[2]; k++) owner.push(-1 - i); });
    let cols = 1, cell = 7, shown = reduced ? total : 0, pick = -1, hover = -1, raf = 0;
    const btns = TESTS.map((t, i) => {
      const b = el("button", "vz-btn", `<i style="background:${t[4]}"></i>${t[0]} <b>${t[1].toLocaleString()}</b>`);
      b.type = "button";
      b.onclick = () => { pick = pick === i ? -1 : i; sync(); };
      b.onmouseenter = () => { hover = i; sync(); };
      b.onmouseleave = () => { hover = -1; sync(); };
      leg.append(b);
      return b;
    });
    function layout() {
      const w = wrap.clientWidth - 40, dpr = window.devicePixelRatio || 1;
      cell = w < 520 ? 5 : 7;
      cols = Math.max(20, Math.floor(w / cell));
      const rows = Math.ceil(total / cols);
      cv.style.width = cols * cell + "px"; cv.style.height = rows * cell + "px";
      cv.width = cols * cell * dpr; cv.height = rows * cell * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    function draw() {
      ctx.clearRect(0, 0, cv.width, cv.height);
      const focus = hover >= 0 ? hover : pick;
      for (let n = 0; n < total; n++) {
        const o = owner[n], crate = o < 0 ? -1 - o : o;
        const x = (n % cols) * cell, y = Math.floor(n / cols) * cell;
        if (n >= shown) { ctx.globalAlpha = 0.12; ctx.fillStyle = "#8a8f98"; }
        else {
          ctx.globalAlpha = focus >= 0 && focus !== crate ? 0.14 : 1;
          ctx.fillStyle = o < 0 ? "#8a8f98" : TESTS[crate][4];
        }
        ctx.fillRect(x, y, cell - 1.5, cell - 1.5);
      }
      ctx.globalAlpha = 1;
    }
    function sync() {
      const focus = hover >= 0 ? hover : pick;
      btns.forEach((b, i) => b.setAttribute("aria-pressed", String(i === pick)));
      if (shown < total) now.innerHTML = `<strong>Running… ${Math.min(shown, total).toLocaleString()} of ${total.toLocaleString()}</strong><span>tract's test suite on QNX 8.0</span>`;
      else if (focus >= 0) {
        const t = TESTS[focus];
        now.innerHTML = `<strong>${t[0]}: ${t[1].toLocaleString()} passed, 0 failed${t[2] ? `, ${t[2]} ignored` : ""}</strong><span>${t[3]}</span>`;
      } else now.innerHTML = `<strong>${passed.toLocaleString()} passed, 0 failed, ${total - passed} ignored upstream</strong><span>All seven tract crates that have unit tests</span>`;
      draw();
    }
    function play() {
      cancelAnimationFrame(raf);
      shown = reduced ? total : 0;
      const step = () => {
        shown = Math.min(total, shown + Math.ceil(total / 110));
        sync();
        if (shown < total) raf = requestAnimationFrame(step);
      };
      step();
    }
    cv.onmousemove = (e) => {
      const r = cv.getBoundingClientRect();
      const n = Math.floor((e.clientY - r.top) / cell) * cols + Math.floor((e.clientX - r.left) / cell);
      const o = owner[n];
      const h = o == null || n >= shown ? -1 : o < 0 ? -1 - o : o;
      if (h !== hover) { hover = h; sync(); }
    };
    cv.onmouseleave = () => { hover = -1; sync(); };
    cv.onclick = () => { if (hover >= 0) { pick = pick === hover ? -1 : hover; sync(); } };
    wrap.querySelector(".vz-thead .vz-btn").onclick = play;
    addEventListener("resize", () => { layout(); draw(); });
    layout(); sync();
    if (reduced || !("IntersectionObserver" in window)) { shown = total; sync(); }
    else {
      const io = new IntersectionObserver((es) => { if (es[0].isIntersecting) { io.disconnect(); play(); } }, { threshold: 0.3 });
      io.observe(wrap);
    }
  }


  // --------------------------------------------------------------- loadaddr
  // Where the Pi firmware puts the boot file, and where the file's first
  // instruction jumps. Drawn to scale over the first 256 MiB of memory.
  function loadaddr(root) {
    const wrap = el("div", "vz vz-load");
    const X = (mib) => 20 + (mib / 256) * 520, LEN = 116, T = X(0.5);
    const CASES = [
      { k: "0x8000000", label: "As shipped: kernel_address=0x8000000", at: 128, cls: "bad",
        text: "The firmware puts the file 128 MiB up. Its first instruction then jumps to <code>0x83828</code>, near the bottom of memory, where nothing was loaded. The board hangs before QNX prints or blinks anything." },
      { k: "0x80000", label: "Fixed: kernel_address=0x80000", at: 0.5, cls: "ok",
        text: "The firmware puts the file at <code>0x80000</code>. The same jump to <code>0x83828</code> now lands 14 KiB inside the file, on QNX's startup code." },
    ];
    const tabs = el("div", "vz-tabs"), plot = el("div", "vz-load-scroll"), cap = el("p");
    cap.setAttribute("aria-live", "polite");
    CASES.forEach((c, i) => {
      const b = el("button", "vz-btn", c.label); b.type = "button";
      b.addEventListener("click", () => show(i)); tabs.append(b);
    });
    function show(i) {
      const c = CASES[i], s = X(c.at);
      [...tabs.children].forEach((b, k) => b.setAttribute("aria-pressed", k === i));
      const arc = c.cls === "bad"
        ? `<path class="jump" d="M ${s + 2} 62 C ${s - 50} 8, ${T + 70} 8, ${T + 4} 56" marker-end="url(#la-${c.cls})"/><text x="${(s + T) / 2}" y="14" text-anchor="middle">first jump: to 0x83828</text>`
        : `<path class="jump" d="M ${T + 1} 40 L ${T + 1} 56" marker-end="url(#la-${c.cls})"/><text x="${T + 12}" y="38">first jump: to 0x83828, inside the file</text>`;
      plot.innerHTML = `<svg viewBox="0 0 560 150" role="img" aria-label="Memory from 0 to 256 MiB. ${c.label}.">
        <defs><marker id="la-${c.cls}" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="var(--${c.cls})"/></marker></defs>
        <rect class="mem" x="20" y="64" width="520" height="36" rx="4"/>
        <rect class="img" x="${s}" y="64" width="${X(LEN) - 20}" height="36" rx="3"/>
        <text class="imgt" x="${s + (X(LEN) - 20) / 2}" y="87" text-anchor="middle">the boot file, 116 MiB</text>
        <g class="${c.cls}">${arc}<circle class="dot" cx="${T + 1}" cy="64" r="4"/></g>
        ${[[0, "0", "start"], [128, "0x8000000 (128 MiB)", "middle"], [256, "256 MiB", "end"]].map(([m, t, a]) =>
          `<line class="tk" x1="${X(m)}" x2="${X(m)}" y1="100" y2="108"/><text x="${X(m)}" y="124" text-anchor="${a}">${t}</text>`).join("")}
        <line class="tk" x1="${T}" x2="${T}" y1="100" y2="130"/><text x="${T + 6}" y="144">0x80000</text>
      </svg>`;
      cap.innerHTML = c.text;
    }
    wrap.append(tabs, plot, cap); root.append(wrap); show(0);
  }


  // -------------------------------------------------------------------- pi5
  // A simplified Raspberry Pi 5, to show where the status light, the card
  // slot and the debug connector are, with the light blinking in the
  // patterns rpi5/blink.sh produces. Sizes are in millimetres, then scaled.
  function pi5(root) {
    const MODES = [
      { k: "run", name: "Running", on: 1, off: 1, text: "Slow blink: QNX is up and the demos are running." },
      { k: "saved", name: "Saved", on: 0.1, off: 0.1, text: "Rapid flicker: finished, results are on the card." },
      { k: "fail", name: "Card not written", on: 2, off: 0.3, text: "Long on, short off: finished, but the card could not be written." },
      { k: "dead", name: "Not started", on: 1, off: 0, text: "Steady: QNX did not start." },
    ];
    const PARTS = [
      ["Status light", "the green light this page reads", [2, 22.6, 7]],
      ["microSD card", "in a slot under the board", [-7, 30, -2]],
      ["Debug serial connector", "three pins between the HDMI sockets", [32.5, 2.5, 10]],
      ["USB-C power", "", [12, -3, 7]],
      ["Ethernet", "", [88, 10.5, 9]],
    ];
    const wrap = el("div", "vz vz-robot vz-pi");
    wrap.innerHTML = `
      <div class="vz-stage3d"></div>
      <div class="vz-netside">
        <div class="vz-tabs">${MODES.map((m) => `<button type="button" class="vz-btn" data-m="${m.k}">${m.name}</button>`).join("")}</div>
        <p class="vz-now"><strong></strong><span></span></p>
        <ol class="vz-parts">${PARTS.map(([n, d]) => `<li><strong>${n}</strong>${d ? `<span>${d}</span>` : ""}</li>`).join("")}</ol>
        <small>Simplified model of a Raspberry Pi 5, not to exact scale. Drag to look around.</small>
      </div>`;
    root.append(wrap);
    const stage = wrap.querySelector(".vz-stage3d"), now = wrap.querySelector(".vz-now");
    let mode = MODES[0], clock = 0;
    function ui() {
      now.firstChild.textContent = mode.name; now.lastChild.textContent = mode.text;
      wrap.querySelectorAll("[data-m]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.m === mode.k));
    }
    wrap.querySelectorAll("[data-m]").forEach((b) => b.addEventListener("click", () => { mode = MODES.find((m) => m.k === b.dataset.m); clock = 0; ui(); }));
    ui();
    loadThree().then(() => {
      const st = studio(stage, wrap); if (!st) return;
      const { T3, scene, cam, M, G, add } = st;
      const S = 1 / 30, LIFT = 0.34;
      let narrow = null;
      const view = () => { const n = stage.clientWidth < 360; if (n === narrow) return; narrow = n; const far = n ? 1.45 : 1.18; st.setView([-2.9 * far, 2.3 * far, 3.0 * far], [-0.05, 0.5, 0]); };
      view();
      const pi = new T3.Group(); pi.position.y = LIFT; scene.add(pi);
      const at = (x, y, z) => [(x - 42.5) * S, z * S, (28 - y) * S];
      // box from x0..x1, y0..y1 on the board (y up the long edge), sitting at height z0, h tall
      const B = (x0, x1, y0, y1, z0, h, mat) => add(G.box((x1 - x0) * S, h * S, (y1 - y0) * S), mat, pi, ...at((x0 + x1) / 2, (y0 + y1) / 2, z0 + h / 2));
      const pcb = M.paint(0x176b3f), gold = M.paint(0xd9b24a), cream = M.paint(0xe8e2d0), usb3 = M.paint(0x2f6fd6), chip = M.rubber;
      const black = M.paint(0x07090b), tan = M.paint(0xb48a56), brass = M.paint(0xb8923a), lid = M.paint(0xc6ccd3), ferrite = M.paint(0x565d66);
      const occ = [];   // footprints already used, so the small parts do not land on big ones
      const P = (x0, x1, y0, y1, z0, h, mat) => { if (z0 === 0) occ.push([x0, x1, y0, y1]); return B(x0, x1, y0, y1, z0, h, mat); };
      const HOLES = [[3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5]];
      // board with rounded corners and real mounting holes
      const X = (x) => (x - 42.5) * S, Z = (y) => (28 - y) * S, R = 3, sh = new T3.Shape();
      sh.moveTo(X(R), Z(0)); sh.lineTo(X(85 - R), Z(0)); sh.quadraticCurveTo(X(85), Z(0), X(85), Z(R));
      sh.lineTo(X(85), Z(56 - R)); sh.quadraticCurveTo(X(85), Z(56), X(85 - R), Z(56));
      sh.lineTo(X(R), Z(56)); sh.quadraticCurveTo(X(0), Z(56), X(0), Z(56 - R));
      sh.lineTo(X(0), Z(R)); sh.quadraticCurveTo(X(0), Z(0), X(R), Z(0));
      HOLES.forEach(([x, y]) => { const h = new T3.Path(); h.absarc(X(x), Z(y), 1.35 * S, 0, Math.PI * 2, true); sh.holes.push(h); });
      const bg = new T3.ExtrudeGeometry(sh, { depth: 1.4 * S, bevelEnabled: false, curveSegments: 10 }); bg.rotateX(Math.PI / 2);
      add(bg, pcb, pi, 0, 0, 0);
      // copper traces, pads and white printing, drawn once onto a texture (12 px per mm)
      const K = 12, cv = document.createElement("canvas"); cv.width = 85 * K; cv.height = 56 * K;
      const c2 = cv.getContext("2d"); c2.scale(K, K); c2.translate(0, 56); c2.scale(1, -1);   // now in board millimetres, y up
      c2.lineCap = "round"; c2.lineJoin = "round";
      const bus = (pts, n, pitch, col) => { c2.strokeStyle = col; c2.lineWidth = 0.22; for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * pitch; c2.beginPath(); pts.forEach(([x, y, dx, dy], j) => { const px = x + o * (dx == null ? 0 : dx), py = y + o * (dy == null ? 1 : dy); j ? c2.lineTo(px, py) : c2.moveTo(px, py); }); c2.stroke(); } };
      const TR = "rgba(120,225,160,.34)";
      bus([[39, 30, 0, 1], [42, 30, 0, 1]], 14, 0.55, TR);                                  // processor to memory
      bus([[39, 24, 0, 1], [47, 24, 0.7, 1], [50, 21, 0.7, 1], [53, 21, 0, 1]], 8, 0.5, TR);  // processor to I/O chip
      bus([[61, 24, 0, 1], [66, 24, 0, 1], [70, 28, 1, 0]], 6, 0.5, TR);                      // I/O chip to USB
      bus([[57, 20, 1, 0], [57, 15, 1, 0], [62, 10, 1, 0.3], [66, 10, 0, 1]], 6, 0.5, TR);    // I/O chip to Ethernet
      bus([[30, 38, 1, 0], [30, 44, 1, 0], [33, 47, 1, 0], [33, 50, 1, 0]], 16, 0.5, TR);     // processor to the 40-pin header
      bus([[25.5, 21, 1, 0], [25.5, 6, 1, 0]], 7, 0.45, TR);                                  // processor to HDMI 0
      bus([[36, 21, 1, 0], [36, 12, 1, 0], [39, 9, 1, 0], [39, 6, 1, 0]], 7, 0.45, TR);       // processor to HDMI 1
      bus([[47.5, 23, 1, 0], [47.5, 17, 1, 0]], 5, 0.5, TR); bus([[54, 20, 1, 0], [54, 17, 1, 0]], 4, 0.5, TR);
      bus([[22, 27, 0, 1], [16, 27, 0, 1], [13, 24, 0.7, 1], [9, 24, 0, 1]], 5, 0.5, TR);     // processor to PCIe
      bus([[16, 15, 1, 0], [16, 19, 1, 0], [22, 24, 0.5, 0.5]], 4, 0.6, "rgba(120,225,160,.45)");
      c2.fillStyle = "rgba(225,190,90,.75)";
      let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
      for (let i = 0; i < 150; i++) { c2.beginPath(); c2.arc(2 + rnd() * 81, 2 + rnd() * 46, 0.2, 0, 7); c2.fill(); }   // vias
      for (let i = 0; i < 20; i++) [51.2, 53.75].forEach((y) => { c2.beginPath(); c2.arc(8.375 + i * 2.54, y, 0.85, 0, 7); c2.fill(); });
      HOLES.forEach(([x, y]) => { c2.beginPath(); c2.arc(x, y, 3, 0, 7); c2.arc(x, y, 1.35, 0, 7, true); c2.fill(); });
      c2.strokeStyle = "rgba(240,244,240,.8)"; c2.lineWidth = 0.18;
      [[21.2, 20.2, 18.6, 18.6], [41.4, 22.4, 10.2, 15.2], [52.4, 19.4, 9.2, 9.2], [12.4, 8.4, 7.2, 7.2], [3.4, 34.4, 13.2, 13.2], [6.6, 49.4, 51.8, 6.1]].forEach((r) => c2.strokeRect(...r));
      c2.fillStyle = "rgba(240,244,240,.85)"; c2.beginPath(); c2.arc(8.2, 48.6, 0.45, 0, 7); c2.fill();   // pin 1 mark
      const label = (t, x, y, size) => { c2.save(); c2.translate(x, y); c2.scale(1, -1); c2.font = `600 ${size || 1.5}px ui-sans-serif, system-ui, sans-serif`; c2.textAlign = "center"; c2.fillText(t, 0, 0); c2.restore(); };
      label("GPIO", 32.5, 47.2); label("UART", 32.5, 6.6, 1.2); label("HDMI0", 25.5, 7.4, 1.2); label("HDMI1", 39, 7.4, 1.2);
      label("CAM/DISP 0", 47.5, 18.4, 1.1); label("CAM/DISP 1", 55.5, 18.4, 1.1); label("PoE", 62, 10.6, 1.2); label("FAN", 64.5, 48, 1.2);
      label("PCIe", 10.6, 29.2, 1.2); label("PWR", 5.2, 13.6, 1.1); label("STAT", 6.4, 22, 1.1); label("BAT", 19.2, 6.4, 1.1);
      const tex = new T3.CanvasTexture(cv); tex.encoding = T3.sRGBEncoding; tex.anisotropy = 8;
      const skin = new T3.Mesh(new T3.PlaneGeometry(85 * S, 56 * S), new T3.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
      skin.rotation.x = -Math.PI / 2; skin.position.set(0, 0.06 * S, 0); skin.receiveShadow = true; pi.add(skin);
      // brass hex standoffs with a screw in each hole
      HOLES.forEach(([x, y]) => {
        const [px, , pz] = at(x, y, 0);
        add(G.cyl(2.7 * S, 2.7 * S, LIFT - 1.4 * S, 6), brass, pi, px, -(LIFT + 1.4 * S) / 2, pz);
        add(G.cyl(2.3 * S, 2.1 * S, 1.3 * S, 20), M.steel, pi, px, 0.65 * S, pz);
        add(G.box(3 * S, 0.3 * S, 0.5 * S), black, pi, px, 1.3 * S, pz).rotation.y = x * 0.7 + y;
        add(G.box(0.5 * S, 0.3 * S, 3 * S), black, pi, px, 1.3 * S, pz).rotation.y = x * 0.7 + y;
      });
      // 40-pin header
      P(7, 58, 49.9, 55.1, 0, 2.5, chip);
      for (let i = 0; i < 20; i++) [51.2, 53.75].forEach((y) => B(8.05 + i * 2.54, 8.7 + i * 2.54, y - 0.32, y + 0.32, 2.5, 6, gold));
      // processor: substrate, metal lid with a raised centre
      P(21.3, 39.7, 20.3, 38.7, 0, 0.6, M.paint(0x24402f));
      B(22, 39, 21, 38, 0.6, 1.6, M.steel); B(24, 37, 23, 36, 2.2, 0.18, lid);
      P(42, 51, 23, 37, 0, 1.1, chip); B(42.8, 43.6, 35.4, 36.2, 1.1, 0.06, cream);    // memory, pin-1 dot
      P(53, 61, 20, 28, 0, 1, chip); B(53.7, 54.4, 26.6, 27.3, 1, 0.06, cream);        // RP1 I/O chip
      P(13, 19, 9, 15, 0, 1, chip); B(13.6, 14.2, 13.8, 14.4, 1, 0.06, cream);         // power management
      P(4, 16, 35, 47, 0, 1.8, M.steel); B(4.6, 15.4, 35.6, 46.4, 1.8, 0.1, lid);      // wireless module can
      P(63, 67, 34, 46, 0, 1.2, chip);
      P(54, 57.4, 30.2, 32.8, 0, 0.9, M.steel);                                        // crystal
      [[20.5, 9.2], [20.5, 13.2], [9, 16.6], [13.2, 16.6], [17.4, 16.6]].forEach(([x, y]) => { P(x, x + 3.2, y, y + 3.2, 0, 2.2, ferrite); B(x + 0.5, x + 2.7, y + 0.5, y + 2.7, 2.2, 0.1, chip); });   // inductors
      // right edge: two USB 2, two USB 3, Ethernet
      P(70, 87.5, 37, 50.5, 0, 15.5, M.steel);
      P(70, 87.5, 20, 33.5, 0, 15.5, M.steel);
      [[37, 50.5, cream], [20, 33.5, usb3]].forEach(([y0, y1, m]) => [1.9, 8.9].forEach((z) => {
        B(87.42, 87.62, y0 + 0.6, y1 - 0.6, z, 5.2, black);                    // opening
        B(87.5, 87.78, y0 + 1.5, y1 - 1.5, z + 1.1, 1.7, m);                   // tongue
        for (let i = 0; i < 4; i++) B(87.6, 87.82, y0 + 3.3 + i * 2, y0 + 4.2 + i * 2, z + 2.8, 0.15, gold);
      }));
      [[37, 50.5], [20, 33.5]].forEach(([y0, y1]) => { B(86.6, 88, y0 - 0.5, y1 + 0.5, 0.8, 0.4, M.steel); B(86.6, 88, y0 - 0.5, y1 + 0.5, 15, 0.4, M.steel); });   // flanges
      P(66, 87.5, 2.5, 18.5, 0, 13.5, M.steel);
      B(87.42, 87.62, 4.4, 16.6, 1.6, 8.6, black); B(87.42, 87.62, 8, 13, 10.2, 1.5, black);   // socket and its latch notch
      for (let i = 0; i < 8; i++) B(87.5, 87.72, 6.6 + i * 1.02, 7.1 + i * 1.02, 2.2, 0.5, gold);
      B(87.45, 87.7, 4.3, 6.5, 11.2, 1.4, M.glow(0x54d66a, 1.1)); B(87.45, 87.7, 14.5, 16.7, 11.2, 1.4, M.glow(0xf0a030, 1.1));
      // PoE and fan connectors
      P(59.6, 64.4, 5.6, 10.4, 0, 2.5, chip);
      [60.75, 63.25].forEach((x) => [6.75, 9.25].forEach((y) => B(x - 0.32, x + 0.32, y - 0.32, y + 0.32, 2.5, 5.5, gold)));
      P(61.5, 68, 50.8, 54.6, 0, 3.4, cream); B(62.2, 67.3, 51.4, 54, 3.4, 0.2, chip);
      // bottom edge: USB-C power, battery connector, two micro HDMI with the debug connector between, camera/display connectors
      P(7.5, 16.5, -1.5, 6, 0, 3.2, M.steel); B(8.3, 15.7, -1.62, -1.44, 0.7, 1.8, black); B(9.6, 14.4, -1.68, -1.5, 1.35, 0.5, cream);
      P(17.6, 20.8, 0.6, 4.6, 0, 3.2, cream); B(18.1, 20.3, 0.4, 0.8, 0.8, 1.8, chip);
      [22, 35.5].forEach((x) => { P(x, x + 7, -1.5, 6, 0, 3, M.steel); B(x + 0.6, x + 6.4, -1.62, -1.44, 0.6, 1.9, black); B(x + 1.4, x + 5.6, -1.68, -1.5, 1.3, 0.5, gold); });
      P(30.5, 34.5, 0.4, 5, 0, 4.2, cream);
      [31.4, 32.5, 33.6].forEach((x) => B(x - 0.25, x + 0.25, 1.6, 3.8, 4.2, 0.5, gold));
      [46, 54].forEach((x) => { P(x, x + 3, 1, 17, 0, 5, cream); B(x + 0.6, x + 2.4, 1.6, 16.4, 5, 0.3, chip); B(x - 0.5, x, 0.6, 17.4, 0, 4.4, chip); });
      // left edge: PCIe connector, power button, status light, card slot underneath
      P(4.6, 7.4, 25, 34.2, 0, 1.6, cream); B(4.2, 5.2, 25.3, 33.9, 1.6, 0.35, chip);
      P(-0.8, 3, 15.5, 19.5, 0, 2.6, cream); B(-1.4, -0.8, 16.3, 18.7, 0.5, 1.6, M.paint(0xf4f1e8));
      const ledMat = M.glow(0x5dff8f, 2);
      B(0.4, 3.6, 21, 24.2, 0, 1.6, ledMat);
      const halo = new T3.Mesh(new T3.SphereGeometry(4.5 * S, 20, 14), new T3.MeshBasicMaterial({ color: 0x5dff8f, transparent: true, opacity: 0.3, blending: T3.AdditiveBlending, depthWrite: false }));
      halo.position.set(...at(2, 22.6, 1.2)); pi.add(halo);
      const ledLight = new T3.PointLight(0x5dff8f, 0, 0.9); ledLight.position.set(...at(2, 22, 5)); pi.add(ledLight);
      B(0, 13, 21.5, 34.5, -3, 1.6, M.steel);
      B(-3, 11, 22.5, 33.5, -2.6, 0.8, chip); B(-2.6, -0.6, 23.5, 32.5, -1.82, 0.05, M.paint(0xd8dde2));
      // small surface parts: capacitors (tan) and resistors (black), kept off everything placed above
      occ.push([-1, 8, 13, 26], [6, 59, 47.5, 56]); HOLES.forEach(([x, y]) => occ.push([x - 3.6, x + 3.6, y - 3.6, y + 3.6]));
      const gCap = [G.box(1.1 * S, 0.6 * S, 0.6 * S), G.box(0.6 * S, 0.6 * S, 1.1 * S)], gRes = [G.box(1.1 * S, 0.4 * S, 0.6 * S), G.box(0.6 * S, 0.4 * S, 1.1 * S)];
      const free = (x, y) => !occ.some(([a, b, c, d]) => x > a - 1.1 && x < b + 1.1 && y > c - 1.1 && y < d + 1.1);
      const small = (x, y, i) => { const r = i % 3 === 0, t = (i >> 1) % 2, g = (r ? gRes : gCap)[t], h = r ? 0.2 : 0.3; add(g, r ? chip : tan, pi, ...at(x, y, h)); occ.push([x - 0.6, x + 0.6, y - 0.6, y + 0.6]); };
      for (let i = 0, n = 0; i < 900 && n < 120; i++) { const x = 1.5 + rnd() * 82, y = 1.5 + rnd() * 46; if (free(x, y)) small(x, y, n++); }
      for (let i = 0; i < 9; i++) { [[23 + i * 1.7, 19.2], [23 + i * 1.7, 39.8], [40.6, 22 + i * 1.7]].forEach(([x, y], j) => { if (free(x, y)) small(x, y, i * 2 + j); }); }   // decoupling ring round the processor
      // numbered markers, placed over the canvas each frame
      const pins = PARTS.map((p, i) => { const d = el("span", "vz-pin", String(i + 1)); d.setAttribute("aria-hidden", "true"); stage.append(d); return [d, new T3.Vector3(...at(...p[2])).add(pi.position)]; });
      const v = new T3.Vector3(), dim = new T3.Color(0x17301f).convertSRGBToLinear(), lit = new T3.Color(0x5dff8f).convertSRGBToLinear();
      st.start((dt) => {
        view(); clock += dt;
        const on = mode.off === 0 || reduced || clock % (mode.on + mode.off) < mode.on;
        ledMat.color.copy(on ? lit : dim); ledMat.emissive.copy(on ? lit : dim); ledMat.emissiveIntensity = on ? 2 : 0.2;
        ledLight.intensity = on ? 1.4 : 0; halo.visible = on;
        const c = stage.querySelector("canvas"), w = c.clientWidth, h = c.clientHeight, ox = c.offsetLeft, oy = c.offsetTop;
        pins.forEach(([d, p]) => { v.copy(p).project(cam); d.style.left = ox + (v.x + 1) / 2 * w + "px"; d.style.top = oy + (1 - v.y) / 2 * h + "px"; });
      });
    }).catch(() => { stage.textContent = "3D view could not load."; });
  }

  const MOUNT = { pipeline, bug, boot, latency, samples, net3d, robot, machines, balance, duel, tests, loadaddr, pi5 };
  document.querySelectorAll("[data-viz]").forEach((n) => MOUNT[n.dataset.viz] && MOUNT[n.dataset.viz](n));
})();
