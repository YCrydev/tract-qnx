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

  // Hero panel: the priority-inheritance control, measured on the Raspberry Pi 5
  // (results/service-control-qnx-rpi5-1..3.log, worst of the three runs).
  const ctl = document.getElementById("ctl");
  if (ctl) {
    const R = {
      on: ["0", "0.24 ms", "All four cores are busy at priority 30. QNX runs the server at the client's priority, 50, so nothing holds it up. Same result in 3 of 3 runs."],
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

  // Film: nothing loads from YouTube until someone presses play or a chapter.
  const film = document.querySelector(".film");
  if (film) {
    const play = (t) => {
      const f = document.createElement("iframe");
      f.src = `https://www.youtube-nocookie.com/embed/${film.dataset.yt}?autoplay=1&rel=0&start=${t}`;
      f.title = "tract-qnx film";
      f.allow = "autoplay; encrypted-media; picture-in-picture; fullscreen";
      f.allowFullscreen = true;
      f.referrerPolicy = "strict-origin-when-cross-origin";
      film.replaceChildren(f);
    };
    const on = (a, t) => a.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey) return;
      e.preventDefault();
      play(t);
      film.scrollIntoView({ block: "center", behavior: reduced ? "auto" : "smooth" });
    });
    on(film.querySelector(".film-play"), 0);
    document.querySelectorAll(".chapters a").forEach((a) => on(a, a.dataset.t));
  }

  // Five kills: replay the measured restart times, 50 times slower.
  const go = document.getElementById("kill-go");
  if (go && !reduced) {
    const rows = [...document.querySelectorAll(".kills li")];
    const say = document.getElementById("kill-say");
    const rest = say.innerHTML;
    const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
    go.hidden = false;
    go.onclick = async () => {
      go.disabled = true;
      rows.forEach((li) => li.classList.add("todo"));
      for (const [i, li] of rows.entries()) {
        const ms = Number(li.dataset.ms);
        say.textContent = `Kill ${i + 1}: the server is gone`;
        say.className = "kill-say down";
        await wait(350);
        li.style.setProperty("--t", `${ms * 50}ms`);
        li.classList.remove("todo");
        await wait(ms * 50);
        say.textContent = `Answering again after ${ms} ms`;
        say.className = "kill-say up";
        await wait(650);
      }
      say.className = "kill-say";
      say.innerHTML = rest;
      go.disabled = false;
    };
  }

  // Status list: switch architecture.
  const items = [...document.querySelectorAll("#checks li")];
  const tabs = [...document.querySelectorAll("[data-arch]")];
  const show = (arch) => {
    tabs.forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.arch === arch)));
    items.forEach((li) => {
      const wait = li.hasAttribute(`data-${arch}-wait`);
      li.classList.toggle("wait", wait);
      li.querySelector("i").textContent = wait ? "…" : "✓";
      li.querySelector("em").textContent = li.dataset[arch];
    });
  };
  tabs.forEach((b) => (b.onclick = () => show(b.dataset.arch)));
  if (items.length) show("arm");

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
