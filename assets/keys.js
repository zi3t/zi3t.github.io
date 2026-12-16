// Keyboard and page behaviour. Every page works without it.
//   H W P B (or 1–4)  home · work · projects · blog      ?    keys
//   Stage pages:  ← → or j k  previous / next book        Enter  open it
//   Blog index:   j k or ↓ ↑  move through posts          Enter  open it
//   Blog post:    ← →  older / newer post                 Esc    back to the index
(() => {
  const PAGES = { h: "/", w: "/work/", p: "/projects/", b: "/blog/", 1: "/", 2: "/work/", 3: "/projects/", 4: "/blog/" };
  const path = location.pathname;
  const dialog = document.getElementById("keys");
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- stage (home, projects) ----------
  const items = [...document.querySelectorAll("[data-item]")];
  const books = [...document.querySelectorAll("[data-book]")];
  const ticks = [...document.querySelectorAll("[data-tick]")];
  const backdrops = [...document.querySelectorAll("[data-backdrop]")];
  const track = document.querySelector(".ticker ol");
  const stage = document.querySelector(".stage");
  const now = document.querySelector("[data-now]");
  let active = 0;

  const centerTicker = () => {
    const li = ticks[active];
    if (!track || !li) return;
    const box = track.parentElement.getBoundingClientRect();
    const target = box.width / 2 - (li.offsetLeft + li.offsetWidth / 2);
    const min = box.width - track.scrollWidth;
    track.style.transform = `translateX(${Math.max(Math.min(target, 0), Math.min(min, 0))}px)`;
  };

  const selectBook = (i) => {
    if (!items.length) return;
    active = (i + items.length) % items.length;
    [items, books, ticks, backdrops].forEach((list) =>
      list.forEach((el, n) => el.classList.toggle("is-active", n === active))
    );
    const it = items[active];
    if (stage) {
      for (const k of ["cloth", "foil", "stage-a", "stage-b"]) {
        const v = it.dataset[k.replace("-a", "A").replace("-b", "B")];
        if (v) stage.style.setProperty(`--${k}`, v);
      }
    }
    if (now) now.textContent = it.dataset.name || "";
    if (it.id && location.hash !== `#${it.id}`) history.replaceState(null, "", `#${it.id}`);
    centerTicker();
  };

  if (items.length) {
    const fromHash = items.findIndex((el) => `#${el.id}` === location.hash);
    selectBook(fromHash < 0 ? 0 : fromHash);
    ticks.forEach((li, n) => li.querySelector("button")?.addEventListener("click", () => selectBook(n)));
    window.addEventListener("resize", centerTicker);
  }

  // ---------- blog index ----------
  const allRows = [...document.querySelectorAll("[data-row]")];
  const visibleRows = () => allRows.filter((a) => !a.closest("li").hidden);
  let row = -1;
  const selectRow = (i) => {
    const rows = visibleRows();
    if (!rows.length) return;
    row = Math.max(0, Math.min(rows.length - 1, i));
    allRows.forEach((a) => a.classList.remove("is-active"));
    rows[row].classList.add("is-active");
    rows[row].scrollIntoView({ block: "nearest", behavior: reduced ? "auto" : "smooth" });
  };

  const filterButtons = [...document.querySelectorAll("[data-topic]")];
  filterButtons.forEach((btn) =>
    btn.addEventListener("click", () => {
      btn.setAttribute("aria-pressed", String(btn.getAttribute("aria-pressed") !== "true"));
      const on = filterButtons.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.topic);
      allRows.forEach((a) => {
        const li = a.closest("li");
        const topics = (li.dataset.topics || "").split("|");
        li.hidden = on.length > 0 && !on.some((t) => topics.includes(t));
        a.classList.remove("is-active");
      });
      row = -1;
    })
  );

  // ---------- blog post ----------
  const meta = document.querySelector("[data-meta]");
  const hero = document.querySelector(".hero");
  if (meta && hero && "IntersectionObserver" in window) {
    new IntersectionObserver(([entry]) => meta.classList.toggle("is-stuck", !entry.isIntersecting)).observe(hero);
  }
  document.querySelectorAll("[data-copy-md]").forEach((btn) =>
    btn.addEventListener("click", async () => {
      try {
        const text = await (await fetch(btn.dataset.copyMd)).text();
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied";
      } catch {
        btn.textContent = "Copy failed";
      }
      setTimeout(() => (btn.textContent = "Copy Markdown"), 1600);
    })
  );
  const prev = document.querySelector("[data-prev]");
  const next = document.querySelector("[data-next]");

  // ---------- keys ----------
  document.querySelectorAll("[data-keys-open]").forEach((b) =>
    b.addEventListener("click", () => dialog?.showModal())
  );

  document.addEventListener("keydown", (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (dialog?.open) return;
    const k = e.key;
    const bodyFocused = document.activeElement === document.body || !document.activeElement;

    if (items.length && (k === "ArrowRight" || k === "j")) { e.preventDefault(); selectBook(active + 1); return; }
    if (items.length && (k === "ArrowLeft" || k === "k")) { e.preventDefault(); selectBook(active - 1); return; }
    if (items.length && k === "Enter" && bodyFocused) {
      const link = items[active]?.querySelector("[data-primary]");
      if (link) { e.preventDefault(); link.click(); }
      return;
    }

    if (allRows.length && (k === "j" || k === "ArrowDown")) { e.preventDefault(); selectRow(row + 1); return; }
    if (allRows.length && (k === "k" || k === "ArrowUp")) { e.preventDefault(); selectRow(row < 0 ? 0 : row - 1); return; }
    if (allRows.length && k === "Enter" && row >= 0 && bodyFocused) { e.preventDefault(); visibleRows()[row]?.click(); return; }

    if (k === "ArrowLeft" && prev) { prev.click(); return; }
    if (k === "ArrowRight" && next) { next.click(); return; }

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
