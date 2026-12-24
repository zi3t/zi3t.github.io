// Keyboard navigation, live HSL hue cycling (after stripe.dev),
// topic/type filters, and expandable list drawers. Every page works without it.
//   H W P B (or 1–4)   home · work · projects · blog      ?   keys
//   Index / Blog:      j k or ↓ ↑  move through rows      Enter  open row
//                      Space       toggle row preview drawer
//   Blog post:         ← →         older / newer post     Esc    back up
//   Any page:          C           step / lock accent hue
(() => {
  const PAGES = { h: "/", w: "/work/", p: "/projects/", b: "/blog/", 1: "/", 2: "/work/", 3: "/projects/", 4: "/blog/" };
  const path = location.pathname;
  const dialog = document.getElementById("keys");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;

  // ---------- live HSL hue cycling (measured from stripe.dev) ----------
  let hue = Number(sessionStorage.getItem("zi3t-hue"));
  if (!Number.isFinite(hue)) hue = 72; // starts at Stripe's acid-lime (#c4e817 zone)
  let hueLocked = reduced || sessionStorage.getItem("zi3t-hue-locked") === "1";
  const hueBtn = document.querySelector("[data-hue-toggle]");

  const applyHue = (h) => {
    const h0 = ((h % 360) + 360) % 360;
    root.style.setProperty("--hue", h0.toFixed(1));
    root.style.setProperty("--highlight", `hsl(${h0.toFixed(1)}deg, 80%, 70%)`);
    root.style.setProperty("--art-fg", `hsl(${h0.toFixed(1)}deg, 40%, 96%)`);
    root.style.setProperty("--ink", `hsl(${h0.toFixed(1)}deg, 30%, 10%)`);
    root.style.setProperty("--bg-a", `hsl(${((h0 + 250) % 360).toFixed(1)}deg, 46%, 96.5%)`);
    root.style.setProperty("--bg-b", `hsl(${((h0 + 12) % 360).toFixed(1)}deg, 46%, 96.5%)`);
    root.style.setProperty("--bg-c", `hsl(${((h0 + 132) % 360).toFixed(1)}deg, 46%, 96.5%)`);
  };

  const syncHueBtn = () => {
    if (!hueBtn) return;
    hueBtn.setAttribute("aria-pressed", String(hueLocked));
    hueBtn.title = hueLocked ? "Accent colour locked (click or press C to step/resume)" : "Live colour cycle (click or press C to step/lock)";
  };

  applyHue(hue);
  syncHueBtn();

  let lastTick = performance.now();
  const stepHue = (now) => {
    const dt = Math.min(0.2, (now - lastTick) / 1000);
    lastTick = now;
    if (!hueLocked && !document.hidden) {
      hue = (hue + dt * 4.2) % 360; // gentle ~85s full spectrum cycle
      applyHue(hue);
    }
    requestAnimationFrame(stepHue);
  };
  if (!reduced) requestAnimationFrame(stepHue);

  window.addEventListener("pagehide", () => {
    sessionStorage.setItem("zi3t-hue", hue.toFixed(1));
  });

  const cycleAccent = () => {
    hue = (hue + 52) % 360;
    applyHue(hue);
    sessionStorage.setItem("zi3t-hue", hue.toFixed(1));
  };

  if (hueBtn) {
    hueBtn.addEventListener("click", (e) => {
      if (e.shiftKey) {
        hueLocked = !hueLocked;
        sessionStorage.setItem("zi3t-hue-locked", hueLocked ? "1" : "0");
        syncHueBtn();
      } else {
        cycleAccent();
      }
    });
  }

  // ---------- expandable list rows (Home Index & Blog Index) ----------
  const allRows = [...document.querySelectorAll("[data-row]")];
  const visibleRows = () => allRows.filter((a) => !a.closest("li")?.hidden);
  let row = -1;

  const setActiveRow = (i) => {
    const rows = visibleRows();
    if (!rows.length) return;
    row = Math.max(0, Math.min(rows.length - 1, i));
    allRows.forEach((a) => {
      a.classList.remove("is-active");
      a.closest(".post-row")?.classList.remove("is-active");
    });
    const el = rows[row];
    el.classList.add("is-active");
    el.closest(".post-row")?.classList.add("is-active");
    el.scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  };

  const toggleDrawer = (li) => {
    if (!li) return;
    const open = !li.classList.contains("is-open");
    li.classList.toggle("is-open", open);
    const btn = li.querySelector("[data-row-toggle]");
    if (btn) btn.setAttribute("aria-expanded", String(open));
  };

  document.querySelectorAll("[data-row-toggle]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      toggleDrawer(btn.closest("li"));
    })
  );

  // ---------- topic / type filters + collapsible folder + ?topic= URL sync ----------
  document.querySelectorAll("[data-filter-folder]").forEach((btn) =>
    btn.addEventListener("click", () => {
      const open = btn.getAttribute("aria-expanded") !== "true";
      btn.setAttribute("aria-expanded", String(open));
      const list = btn.parentElement?.querySelector("[data-filter-list]");
      if (list) list.hidden = !open;
    })
  );

  const filterButtons = [...document.querySelectorAll("[data-topic]")];
  const applyFilters = (syncUrl = false) => {
    const on = filterButtons.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.topic);
    allRows.forEach((a) => {
      const li = a.closest("li");
      if (!li) return;
      const topics = (li.dataset.topics || "").split("|");
      li.hidden = on.length > 0 && !on.some((t) => topics.includes(t));
      a.classList.remove("is-active");
      a.closest(".post-row")?.classList.remove("is-active");
    });
    row = -1;
    if (syncUrl && filterButtons.length) {
      const u = new URL(location.href);
      if (on.length) u.searchParams.set("topic", on.map((t) => t.toLowerCase()).join(","));
      else u.searchParams.delete("topic");
      history.replaceState(null, "", u);
    }
  };

  if (filterButtons.length) {
    const qs = new URLSearchParams(location.search).get("topic");
    if (qs) {
      const wanted = new Set(qs.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean));
      filterButtons.forEach((b) => {
        if (wanted.has((b.dataset.topic || "").toLowerCase())) b.setAttribute("aria-pressed", "true");
      });
      applyFilters(false);
    }
    filterButtons.forEach((btn) =>
      btn.addEventListener("click", () => {
        btn.setAttribute("aria-pressed", String(btn.getAttribute("aria-pressed") !== "true"));
        applyFilters(true);
      })
    );
  }

  // ---------- blog post sticky mini-title & copy markdown ----------
  const meta = document.querySelector("[data-meta]");
  const hero = document.querySelector(".hero");
  if (meta && hero && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => meta.classList.toggle("is-stuck", !entry.isIntersecting)).observe(hero);
  }
  document.querySelectorAll("[data-copy-md]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const label = btn.querySelector("span") || btn;
      const orig = label.textContent || "Copy for LLM";
      try {
        const text = await (await fetch(btn.dataset.copyMd)).text();
        await navigator.clipboard.writeText(text);
        label.textContent = "Copied!";
      } catch {
        label.textContent = "Copy failed";
      }
      setTimeout(() => (label.textContent = orig), 1600);
    })
  );

  // ---------- prose image lightbox ----------
  const lb = document.getElementById("img-lightbox");
  const lbImg = lb?.querySelector("[data-lightbox-img]");
  const lbCap = lb?.querySelector("[data-lightbox-caption]");
  if (lb && lbImg) {
    document.querySelectorAll(".prose figure img, .prose > p > img").forEach((img) =>
      img.addEventListener("click", () => {
        lbImg.src = img.currentSrc || img.src;
        lbImg.alt = img.alt || "";
        const cap = img.closest("figure")?.querySelector("figcaption")?.textContent || img.alt || "Figure";
        if (lbCap) lbCap.textContent = cap;
        lb.showModal();
      })
    );
    lb.querySelector("[data-lightbox-close]")?.addEventListener("click", () => lb.close());
    lb.addEventListener("click", (e) => { if (e.target === lb) lb.close(); });
  }
  document.querySelectorAll("[data-copy-code]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      const code = btn.closest(".code-block")?.querySelector("pre code");
      if (!code) return;
      const lines = code.querySelectorAll(".line");
      const text = lines.length ? [...lines].map((el) => el.textContent || "").join("\n") : (code.textContent || "");
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied ✓";
      } catch {
        btn.textContent = "Failed";
      }
      setTimeout(() => (btn.textContent = "Copy"), 1500);
    })
  );
  const prev = document.querySelector("[data-prev]");
  const next = document.querySelector("[data-next]");

  // ---------- keyboard shortcuts ----------
  document.querySelectorAll("[data-keys-open]").forEach((b) =>
    b.addEventListener("click", () => dialog?.showModal())
  );

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(t.tagName))) return;
    if (dialog?.open) return;
    const k = e.key;
    const bodyFocused = document.activeElement === document.body || !document.activeElement;

    if (allRows.length && (k === "j" || k === "ArrowDown")) { e.preventDefault(); setActiveRow(row + 1); return; }
    if (allRows.length && (k === "k" || k === "ArrowUp")) { e.preventDefault(); setActiveRow(row < 0 ? 0 : row - 1); return; }
    if (allRows.length && k === "Enter" && row >= 0 && bodyFocused) { e.preventDefault(); visibleRows()[row]?.click(); return; }
    if (allRows.length && k === " " && row >= 0 && bodyFocused) {
      const li = visibleRows()[row]?.closest("li");
      if (li?.querySelector("[data-row-toggle]")) { e.preventDefault(); toggleDrawer(li); return; }
    }

    if (k === "ArrowLeft" && prev) { prev.click(); return; }
    if (k === "ArrowRight" && next) { next.click(); return; }

    if (k.toLowerCase() === "c" && !e.shiftKey) { cycleAccent(); return; }

    const dest = PAGES[k.toLowerCase()];
    if (dest && !e.shiftKey) {
      if (dest !== path) location.href = dest;
      return;
    }
    if (k === "Escape") {
      if (path.startsWith("/blog/") && path !== "/blog/") location.href = "/blog/";
      else if (path !== "/") location.href = "/";
      return;
    }
    if (k === "?" || (e.shiftKey && e.code === "Slash")) { e.preventDefault(); dialog?.showModal(); }
  });
})();
