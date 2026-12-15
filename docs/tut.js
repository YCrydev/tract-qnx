// Tutorial pages: copy buttons on commands, a label on program output,
// and an "On this page" list on wide screens.
(function () {
  const layout = document.querySelector(".layout"), main = layout && layout.querySelector("main");
  if (!main) return;

  // Blocks marked data-kind="out" in the page are program output.
  const pres = [...main.querySelectorAll("pre")].filter((p) => !p.closest(".vz"));
  const kinds = pres.map((pre) => (pre.dataset.kind === "out" ? "out" : "cmd"));
  pres.forEach((pre, i) => {
    const box = document.createElement("div");
    box.className = "codewrap " + kinds[i];
    pre.replaceWith(box); box.append(pre);
    if (kinds[i] === "out") {
      const tag = document.createElement("span"); tag.className = "codetag"; tag.textContent = "Output"; box.append(tag);
    } else if (navigator.clipboard) {
      const btn = document.createElement("button");
      btn.type = "button"; btn.className = "copy"; btn.textContent = "Copy";
      btn.onclick = () => navigator.clipboard.writeText(pre.textContent.replace(/\n$/, "")).then(() => {
        btn.textContent = "Copied"; setTimeout(() => (btn.textContent = "Copy"), 1400);
      });
      box.append(btn);
    }
  });

  // On a phone the step list is one scrolling row: bring the current step into view.
  const cur = document.querySelector(".side a[aria-current]"), row = cur && cur.closest("ol");
  if (row && row.scrollWidth > row.clientWidth) row.scrollLeft = cur.offsetLeft - row.offsetLeft - 12;

  // On this page.
  const heads = [...main.querySelectorAll("h2")];
  if (heads.length < 3) return;
  const nav = document.createElement("nav"); nav.className = "onpage"; nav.setAttribute("aria-label", "On this page");
  nav.innerHTML = "<h4>On this page</h4>";
  const links = heads.map((h, i) => {
    if (!h.id) h.id = "s-" + (h.textContent.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || i);
    const a = document.createElement("a"); a.href = "#" + h.id; a.textContent = h.textContent.replace(/^\d+\.\s*/, ""); nav.append(a); return a;
  });
  layout.append(nav);
  if (!("IntersectionObserver" in window)) return;
  const spy = new IntersectionObserver((es) => es.forEach((e) => {
    if (!e.isIntersecting) return;
    links.forEach((a) => a.classList.toggle("on", a.hash === "#" + e.target.id));
  }), { rootMargin: "-12% 0px -78% 0px" });
  heads.forEach((h) => spy.observe(h));
})();
