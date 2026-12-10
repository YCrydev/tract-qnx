// Landing page behaviour: scroll progress, section highlight, count-up
// numbers, reveal on scroll, architecture switch and copy buttons.
(function () {
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const hasIO = "IntersectionObserver" in window;

  // Scroll progress bar.
  const bar = document.querySelector(".progress");
  const onScroll = () => {
    const max = document.documentElement.scrollHeight - innerHeight;
    if (bar) bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
  };
  addEventListener("scroll", onScroll, { passive: true });
  onScroll();

  // Highlight the section being read.
  const links = [...document.querySelectorAll(".secnav a")];
  const byId = Object.fromEntries(links.map((a) => [a.hash.slice(1), a]));
  if (hasIO) {
    const spy = new IntersectionObserver((es) => {
      es.forEach((e) => {
        if (!e.isIntersecting) return;
        links.forEach((a) => a.classList.remove("on"));
        const a = byId[e.target.id];
        if (a) { a.classList.add("on"); const n = a.parentElement; if (n.scrollWidth > n.clientWidth) n.scrollLeft = a.offsetLeft - (n.clientWidth - a.offsetWidth) / 2; }
      });
    }, { rootMargin: "-30% 0px -60% 0px" });
    Object.keys(byId).forEach((id) => { const s = document.getElementById(id); if (s) spy.observe(s); });
  }

  // Reveal sections as they come into view.
  const rev = [...document.querySelectorAll(".reveal")];
  if (reduced || !hasIO) rev.forEach((n) => n.classList.add("in"));
  else {
    const io = new IntersectionObserver((es) => {
      es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } });
    }, { rootMargin: "0px 0px -8% 0px" });
    rev.forEach((n) => io.observe(n));
  }

  // Count the headline numbers up once.
  document.querySelectorAll("[data-count]").forEach((n) => {
    const to = Number(n.dataset.count);
    if (reduced) return;
    const t0 = performance.now(), dur = 1100;
    const tick = (t) => {
      const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3);
      n.textContent = Math.round(to * e).toLocaleString("en-US");
      if (k < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });

  // Hero panel: the priority-inheritance control, measured on QNX 8.0.
  const ctl = document.getElementById("ctl");
  if (ctl) {
    const R = {
      on: ["0", "0.38 ms", "QNX runs the server at the client's priority, 50, so the load at priority 30 cannot hold it up. Same result in 3 of 3 runs."],
      off: ["501", "8.2 ms", "On a fixed-priority channel the server stays at priority 10, below the load at 30, and one request in ten waits. Same result in 3 of 3 runs."],
    };
    const set = (k) => {
      ctl.classList.toggle("off", k === "off");
      ctl.querySelectorAll("[data-inh]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.inh === k)));
      document.getElementById("ctl-late").textContent = R[k][0];
      document.getElementById("ctl-worst").textContent = R[k][1];
      document.getElementById("ctl-say").textContent = R[k][2];
    };
    ctl.querySelectorAll("[data-inh]").forEach((b) => (b.onclick = () => set(b.dataset.inh)));
    set("on");
  }

  // Status list: switch architecture.
  const items = [...document.querySelectorAll("#checks li")];
  const tabs = [...document.querySelectorAll("[data-arch]")];
  const show = (arch) => {
    tabs.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.arch === arch)));
    items.forEach((li) => {
      const wait = arch === "arm" && li.hasAttribute("data-arm-wait");
      li.classList.toggle("wait", wait);
      li.querySelector("i").textContent = wait ? "…" : "✓";
      li.querySelector("em").textContent = li.dataset[arch];
    });
  };
  tabs.forEach((b) => (b.onclick = () => show(b.dataset.arch)));
  if (items.length) show("x86");

  // Copy buttons on code blocks.
  document.querySelectorAll(".wrap > section pre, .wrap > pre").forEach((pre) => {
    if (pre.closest(".vz") || !navigator.clipboard) return;
    const box = document.createElement("div");
    box.className = "codewrap";
    pre.replaceWith(box);
    const btn = document.createElement("button");
    btn.type = "button"; btn.className = "copy"; btn.textContent = "Copy";
    btn.onclick = () => navigator.clipboard.writeText(pre.textContent).then(() => {
      btn.textContent = "Copied";
      setTimeout(() => (btn.textContent = "Copy"), 1400);
    });
    box.append(pre, btn);
  });
})();
