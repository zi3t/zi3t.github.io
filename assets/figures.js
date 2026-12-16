// Live 3D line drawings for the [ FIG ] frames, after stripe.dev.
//
// Each canvas names its model in data-fig. Models are wireframes in world
// units (y up, roughly -1..1), drawn with perspective and depth-faded lines.
//
// Interaction, per figure:
//   drag the drawing       orbit the model; it keeps turning, then settles
//   double-click           reset the view
//   hover                  the model reacts (the arm reaches for the pointer,
//                          the top book opens, the gyroscope spins up, ...)
//   click / Enter          hustler's network fires a wave of signals
//   arrow keys (focused)   orbit; Space pauses; 0 resets the view
//   the frame's title bar  drag the window; it springs back
//   the [II] button        pause or play
// Drawing runs only while a frame is on screen. With reduced motion nothing
// moves on its own; it still answers drags and the pointer.
(() => {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const PAPER = "#f6f7f4", INK = "#1e1e1e";
  const damp = (a, b, lambda, dt) => b + (a - b) * Math.exp(-lambda * dt);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  // Rodrigues: rotate v about unit axis k by angle a.
  const rot = (v, k, a) => {
    const c = Math.cos(a), s = Math.sin(a), d = k[0] * v[0] + k[1] * v[1] + k[2] * v[2], x = cross(k, v);
    return [v[0] * c + x[0] * s + k[0] * d * (1 - c), v[1] * c + x[1] * s + k[1] * d * (1 - c), v[2] * c + x[2] * s + k[2] * d * (1 - c)];
  };
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];

  // ---------------------------------------------------------------- drawing
  // Models push 3D segments and nodes; flush() projects, depth-fades and
  // strokes them in a few batched paths.
  const makePen = () => {
    const segs = [], nodes = [];
    const pen = {
      line(a, b, o) { segs.push([a, b, o && o.alpha != null ? o.alpha : 1, o && o.dash ? 1 : 0]); },
      poly(pts, closed, o) {
        for (let i = 0; i < pts.length - 1; i++) pen.line(pts[i], pts[i + 1], o);
        if (closed) pen.line(pts[pts.length - 1], pts[0], o);
      },
      circle(c, u, v, r, o, n = 40) {
        const pts = [];
        for (let i = 0; i < n; i++) { const a = (i / n) * Math.PI * 2; pts.push(add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r)))); }
        pen.poly(pts, true, o);
      },
      rect(c, u, v, hu, hv, o) {
        const p = (a, b) => add(c, add(mul(u, a * hu), mul(v, b * hv)));
        pen.poly([p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)], true, o);
      },
      box(c, ax, ay, az, hx, hy, hz, o) {
        const P = (i, j, k) => add(c, add(mul(ax, i * hx), add(mul(ay, j * hy), mul(az, k * hz))));
        for (const j of [-1, 1]) for (const k of [-1, 1]) pen.line(P(-1, j, k), P(1, j, k), o);
        for (const i of [-1, 1]) for (const k of [-1, 1]) pen.line(P(i, -1, k), P(i, 1, k), o);
        for (const i of [-1, 1]) for (const j of [-1, 1]) pen.line(P(i, j, -1), P(i, j, 1), o);
      },
      beam(a, b, w, o) { // a square tube from a to b
        const d = norm(sub(b, a)), u = norm(cross(d, Math.abs(d[1]) < 0.9 ? Y : X)), v = cross(u, d);
        const ring = (p) => [add(p, add(mul(u, w), mul(v, w))), add(p, add(mul(u, -w), mul(v, w))), add(p, add(mul(u, -w), mul(v, -w))), add(p, add(mul(u, w), mul(v, -w)))];
        const A = ring(a), B = ring(b);
        pen.poly(A, true, o); pen.poly(B, true, o);
        for (let i = 0; i < 4; i++) pen.line(A[i], B[i], o);
      },
      node(p, r, filled) { nodes.push([p, r, filled]); },
    };
    const flush = (ctx, view, cx, cy, k) => {
      const D = 3.6;
      const proj = (p) => { const q = view(p), per = D / (D - q[2]); return [cx + q[0] * k * per, cy - q[1] * k * per, q[2], per]; };
      const paths = new Map();
      for (const [a, b, alpha, dash] of segs) {
        const A = proj(a), B = proj(b);
        const depth = clamp(0.42 + 0.58 * ((A[2] + B[2]) / 2 + 1) / 2, 0.22, 1);
        const level = Math.round(clamp(alpha * depth, 0, 1) * 6);
        if (!level) continue;
        const key = dash * 10 + level;
        let path = paths.get(key);
        if (!path) paths.set(key, (path = new Path2D()));
        path.moveTo(A[0], A[1]); path.lineTo(B[0], B[1]);
      }
      ctx.strokeStyle = INK; ctx.lineWidth = 1;
      for (const [key, path] of paths) {
        ctx.globalAlpha = (key % 10) / 6;
        ctx.setLineDash(key >= 10 ? [1.5, 3] : []);
        ctx.stroke(path);
      }
      ctx.setLineDash([]);
      nodes.map(([p, r, f]) => [proj(p), r, f]).sort((a, b) => a[0][2] - b[0][2]).forEach(([P, r, f]) => {
        ctx.globalAlpha = clamp(0.5 + 0.5 * (P[2] + 1) / 2, 0.45, 1);
        ctx.beginPath(); ctx.arc(P[0], P[1], Math.max(1.2, r * k * P[3]), 0, Math.PI * 2);
        ctx.fillStyle = f ? INK : PAPER; ctx.fill();
        if (r * k > 2) ctx.stroke();
      });
      ctx.globalAlpha = 1;
      segs.length = 0; nodes.length = 0;
    };
    return { pen, flush };
  };

  // ----------------------------------------------------------------- models
  // Each factory returns { yaw, pitch, drift, frame(pen, t, dt, input) }.
  // drift: "spin" turns slowly all the way round; "sway" rocks side to side.
  const MODELS = {
    // A robot arm on a turntable solving its inverse kinematics (yaw from the
    // target bearing, then two-link elbow-up). It traces a figure-eight; on
    // hover it reaches for the pointer instead.
    arm: () => {
      const L1 = 0.6, L2 = 0.52, BASE = -0.62, SH = BASE + 0.2;
      let tgt = [0.4, 0, 0.2];
      const trail = [];
      return { yaw: 0.55, pitch: 0.28, drift: "sway", frame(pen, t, dt, inp) {
        for (let i = -2; i <= 2; i++) {
          pen.line([i * 0.3, BASE, -0.6], [i * 0.3, BASE, 0.6], { alpha: 0.22 });
          pen.line([-0.6, BASE, i * 0.3], [0.6, BASE, i * 0.3], { alpha: 0.22 });
        }
        let goal = [0.46 * Math.sin(t * 0.7), 0.02 + 0.24 * Math.sin(t * 1.4), 0.34 * Math.cos(t * 0.7)];
        if (inp.hover > 0.001) goal = lerp3(goal, inp.pointer3(), inp.hover);
        tgt = tgt.map((v, i) => damp(v, goal[i], 7, dt));

        const yaw = Math.atan2(tgt[2], tgt[0]);
        const r = Math.max(0.12, Math.hypot(tgt[0], tgt[2])), h = tgt[1] - SH;
        const d = clamp(Math.hypot(r, h), 0.2, L1 + L2 - 1e-3);
        const q2 = Math.acos(clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1));
        const q1 = Math.atan2(h, r) + Math.atan2(L2 * Math.sin(q2), L1 + L2 * Math.cos(q2));
        const dir = [Math.cos(yaw), 0, Math.sin(yaw)];
        const at = (rad, hh) => [dir[0] * rad, SH + hh, dir[2] * rad];
        const sh = at(0, 0);
        const el = at(L1 * Math.cos(q1), L1 * Math.sin(q1));
        const wr = at(L1 * Math.cos(q1) + L2 * Math.cos(q1 - q2), L1 * Math.sin(q1) + L2 * Math.sin(q1 - q2));
        const side = norm(cross(dir, Y));

        // base: a short cylinder and the turntable, which shows the yaw
        for (const y of [BASE, BASE + 0.08]) pen.circle([0, y, 0], X, Z, 0.16);
        for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + yaw; pen.line([0.16 * Math.cos(a), BASE, 0.16 * Math.sin(a)], [0.16 * Math.cos(a), BASE + 0.08, 0.16 * Math.sin(a)]); }
        pen.beam([0, BASE + 0.08, 0], sh, 0.05);
        // links and joints (joint discs lie in the arm's plane)
        pen.beam(sh, el, 0.034); pen.beam(el, wr, 0.026);
        for (const [p, rr] of [[sh, 0.07], [el, 0.055]]) { pen.circle(add(p, mul(side, 0.04)), dir, Y, rr); pen.circle(add(p, mul(side, -0.04)), dir, Y, rr); }
        // a two-finger gripper pointing along the forearm
        const fa = norm(sub(wr, el));
        const tip = add(wr, mul(fa, 0.08));
        for (const s of [-1, 1]) { const f0 = add(wr, mul(side, 0.035 * s)); pen.line(f0, add(f0, mul(fa, 0.09))); }
        pen.line(add(wr, mul(side, -0.035)), add(wr, mul(side, 0.035)));
        // the path the gripper has drawn, and the target
        if (!trail.length || Math.hypot(...sub(tip, trail[trail.length - 1])) > 0.01) { trail.push(tip); if (trail.length > 140) trail.shift(); }
        for (let i = 0; i < trail.length - 1; i++) pen.line(trail[i], trail[i + 1], { dash: true, alpha: 0.4 + 0.6 * (i / trail.length) });
        for (const ax of [X, Y, Z]) pen.line(add(goal, mul(ax, -0.05)), add(goal, mul(ax, 0.05)), { alpha: 0.8 });
      } };
    },

    // A stack of books; the top one opens and its pages fan. Hover opens it
    // wide.
    books: () => {
      let open = 0.4;
      return { yaw: 0.7, pitch: 0.42, drift: "sway", frame(pen, t, dt, inp) {
        const W = 0.9, Dp = 0.62, T = 0.13, BASE = -0.55;
        const turn = (a) => [[Math.cos(a), 0, -Math.sin(a)], Y, [Math.sin(a), 0, Math.cos(a)]];
        [[0, 0, 0], [0.05, 0.1, 0.02], [-0.04, -0.07, -0.02], [0.03, 0.05, 0.01]].forEach(([ox, a, oz], i) => {
          const [ax, ay, az] = turn(a), c = [ox, BASE + T / 2 + i * T, oz];
          pen.box(c, ax, ay, az, W / 2, T / 2, Dp / 2);
          // the spine's bands and the page edges on the fore-edge
          const sp = add(c, mul(ax, -W / 2));
          for (const s of [-0.6, 0.6]) pen.line(add(sp, add(mul(ay, -T / 2), mul(az, s * Dp / 2))), add(sp, add(mul(ay, T / 2), mul(az, s * Dp / 2))), { alpha: 0.6 });
          const fe = add(c, mul(ax, W / 2 - 0.002));
          for (const s of [-0.25, 0.25]) pen.line(add(fe, add(mul(ay, s * T), mul(az, -Dp / 2 + 0.02))), add(fe, add(mul(ay, s * T), mul(az, Dp / 2 - 0.02))), { alpha: 0.4 });
        });
        // top book: back board, fanning pages, front board, hinged at the spine
        const y0 = BASE + 4 * T, hx = -W / 2;
        const goal = 0.3 + 0.55 * (0.5 + 0.5 * Math.sin(t * 0.8));
        open = damp(open, goal + (2.05 - goal) * inp.hover, 4, dt);
        const leaf = (y, ang, o) => {
          const p = (x, z) => { const dx = x - hx; return [hx + dx * Math.cos(ang), y + dx * Math.sin(ang), z]; };
          pen.poly([p(hx, -Dp / 2), p(W / 2, -Dp / 2), p(W / 2, Dp / 2), p(hx, Dp / 2)], true, o);
          return p;
        };
        leaf(y0, 0);
        const pages = 9;
        for (let i = 1; i <= pages; i++) leaf(y0 + 0.012, open * (i / (pages + 1)) * 0.96, { alpha: 0.35 + 0.4 * (i / pages) });
        const front = leaf(y0 + T * 0.9, open);
        // a title block on the front board
        pen.poly([front(hx + 0.16, -0.16), front(hx + 0.56, -0.16), front(hx + 0.56, 0.16), front(hx + 0.16, 0.16)], true, { alpha: 0.55 });
        pen.line([hx, y0, -Dp / 2], [hx, y0 + T * 0.9, -Dp / 2]); pen.line([hx, y0, Dp / 2], [hx, y0 + T * 0.9, Dp / 2]);
        pen.line([-0.7, BASE, -0.4], [0.7, BASE, -0.4], { alpha: 0.25 }); pen.line([-0.7, BASE, 0.4], [0.7, BASE, 0.4], { alpha: 0.25 });
      } };
    },

    // A page passing under a scanner. Clutter blocks peel off the sheet as
    // the scan line reaches them and clean lines of text take their place.
    // Hover speeds the scanner up.
    page: () => {
      let u = 0, speed = 0.12;
      return { yaw: -0.45, pitch: 0.18, drift: "sway", frame(pen, t, dt, inp) {
        speed = damp(speed, 0.12 + 0.3 * inp.hover, 5, dt);
        if (inp.animate || inp.hover > 0.01) u = (u + speed * dt) % 1;
        const W = 0.56, H = 0.74, rows = 12;
        pen.rect([0, 0, 0], X, Y, W, H);
        pen.rect([0.03, -0.03, -0.04], X, Y, W, H, { alpha: 0.3 }); // the sheet behind
        const top = H - 0.1, gap = (2 * H - 0.18) / rows;
        const scanY = H + 0.05 - u * (2 * H + 0.25);
        const fadeBack = u > 0.9 ? (u - 0.9) / 0.1 : 0;
        for (let i = 0; i < rows; i++) {
          const y = top - i * gap, clutter = i % 3 === 1, len = 0.62 + 0.3 * (((i * 7) % 4) / 4);
          if (!clutter) { pen.line([-W + 0.06, y, 0], [-W + 0.06 + (2 * W - 0.12) * len, y, 0]); continue; }
          const p = fadeBack ? 0 : clamp((y - scanY) / 0.35, 0, 1);
          const lift = p * p, a = fadeBack ? fadeBack : 1 - p;
          // clean text appears underneath
          const clean = fadeBack ? 1 - fadeBack : p;
          if (clean > 0.02) pen.line([-W + 0.06, y, 0], [-W + 0.06 + (2 * W - 0.12) * 0.8, y, 0], { alpha: clean });
          if (a > 0.02) {
            const c = [lift * 0.25, y + lift * 0.15, 0.02 + lift * 0.7];
            const v = rot(Y, X, -lift * 1.3), u2 = rot(X, Y, lift * 0.5);
            pen.rect(c, u2, v, W - 0.07, gap * 0.38, { alpha: a, dash: true });
            pen.line(add(c, add(mul(u2, -(W - 0.07)), mul(v, -gap * 0.38))), add(c, add(mul(u2, W - 0.07), mul(v, gap * 0.38))), { alpha: a * 0.8 });
          }
        }
        if (scanY < H && scanY > -H) {
          pen.line([-W - 0.08, scanY, 0.08], [W + 0.08, scanY, 0.08]);
          for (const s of [-1, 1]) pen.rect([s * (W + 0.08), scanY, 0.08], Y, Z, 0.03, 0.03);
        }
      } };
    },

    // A small network in 3D. A wave of activation travels from the inputs to
    // the outputs; clicking fires another.
    net: () => {
      const layers = [4, 6, 6, 3], radius = [0.3, 0.42, 0.42, 0.24];
      const pos = layers.map((n, l) => Array.from({ length: n }, (_, i) => {
        const a = (i / n) * Math.PI * 2 + l * 0.4;
        return [(l - 1.5) * 0.5, radius[l] * Math.cos(a), radius[l] * Math.sin(a)];
      }));
      const waves = [];
      let next = 0;
      return { yaw: 0.55, pitch: 0.22, drift: "spin", frame(pen, t, dt, inp) {
        if (inp.animate && t >= next) { waves.push(t); next = t + 1.8; }
        if (inp.clicks.length) waves.push(t);
        while (waves.length && t - waves[0] > 4) waves.shift();
        const act = (l) => waves.reduce((m, w) => Math.max(m, Math.exp(-Math.pow((t - w) * 1.3 - l, 2) * 10)), 0);
        for (let l = 0; l < layers.length - 1; l++)
          pos[l].forEach((a, i) => pos[l + 1].forEach((b, j) => {
            pen.line(a, b, { alpha: 0.22 });
            if ((i * 3 + j + l) % 2) return;
            for (const w of waves) {
              const f = (t - w) * 1.3 - l;
              if (f > 0 && f < 1) pen.node(lerp3(a, b, f), 0.012, true);
            }
          }));
        pos.forEach((ring, l) => {
          const lit = act(l);
          ring.forEach((p) => pen.node(p, 0.045 + 0.015 * lit, lit > 0.5));
          pen.circle([ring[0][0], 0, 0], Y, Z, radius[l] + 0.08, { alpha: 0.18 });
        });
      } };
    },

    // A gyroscope: three gimbal rings and a spinning rotor. Hover spins it up.
    rings: () => {
      let a1 = 0, a2 = 0, a3 = 0, boost = 0;
      return { yaw: 0.2, pitch: 0.3, drift: "sway", frame(pen, t, dt, inp) {
        boost = damp(boost, inp.hover, 3, dt);
        const k = (inp.animate ? 1 : 0) + boost * 3;
        a1 += dt * 0.25 * k; a2 += dt * 0.4 * k; a3 += dt * 2.4 * k;
        const f1 = [rot(X, Y, a1), Y, rot(Z, Y, a1)];
        const f2 = [f1[0], rot(f1[1], f1[0], a2), rot(f1[2], f1[0], a2)];
        const f3 = [rot(f2[0], f2[2], a2 * 0.7), rot(f2[1], f2[2], a2 * 0.7), f2[2]];
        const O = [0, 0, 0];
        pen.circle(O, f1[0], f1[1], 0.82); pen.circle(O, f1[0], f1[1], 0.78, { alpha: 0.5 });
        pen.circle(O, f2[1], f2[2], 0.66); pen.circle(O, f2[1], f2[2], 0.62, { alpha: 0.5 });
        pen.circle(O, f3[0], f3[1], 0.5);
        // pivots joining each ring to the next
        for (const s of [-1, 1]) {
          pen.line(mul(f1[0], 0.82 * s), mul(f1[0], 0.62 * s));
          pen.line(mul(f2[2], 0.66 * s), mul(f2[2], 0.5 * s));
        }
        // the rotor: a disc with spokes, spinning on the inner ring's axle
        const ax = f3[2], u0 = f3[0], v0 = f3[1];
        pen.line(mul(ax, -0.5), mul(ax, 0.5));
        for (const h of [-0.04, 0.04]) pen.circle(mul(ax, h), u0, v0, 0.32);
        for (let i = 0; i < 8; i++) { const d = rot(u0, ax, a3 + (i / 8) * Math.PI * 2); pen.line(mul(d, 0.06), mul(d, 0.32), { alpha: 0.7 }); }
        pen.circle([0, -0.98, 0], X, Z, 0.3, { alpha: 0.3 });
        pen.line([0, -0.98, 0], mul(f1[1], -0.82), { alpha: 0.6 });
      } };
    },

    // A twisted ribbon of lines. Moving the pointer across changes the twist.
    sweep: () => {
      let twist = 3;
      return { yaw: 0.35, pitch: 0.25, drift: "sway", frame(pen, t, dt, inp) {
        twist = damp(twist, 3 + (inp.hover > 0.01 ? inp.px * 4 : 0), 4, dt);
        const N = 64, left = [], right = [];
        for (let i = 0; i <= N; i++) {
          const x = -1 + (2 * i) / N, a = twist * x + t * 0.5;
          const L = 0.5 * (0.65 + 0.35 * Math.sin(x * 3 + t * 0.8));
          const p = [x * 0.95, Math.cos(a) * L, Math.sin(a) * L], q = [x * 0.95, -Math.cos(a) * L, -Math.sin(a) * L];
          pen.line(p, q, { alpha: 0.85 });
          left.push(p); right.push(q);
        }
        pen.poly(left); pen.poly(right);
        pen.line([-1, 0, 0], [1, 0, 0], { alpha: 0.3, dash: true });
      } };
    },
  };

  // ------------------------------------------------------------- the frames
  const dots = (ctx, w, h, step) => {
    ctx.fillStyle = "rgba(30,30,30,.26)";
    for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) ctx.fillRect(x - 0.5, y - 0.5, 1, 1);
  };

  document.querySelectorAll("canvas[data-fig]").forEach((canvas) => {
    const make = MODELS[canvas.dataset.fig];
    if (!make) return;
    const model = make();
    const { pen, flush } = makePen();
    const ctx = canvas.getContext("2d");
    const frameEl = canvas.closest(".fig");
    const toggle = frameEl && frameEl.querySelector("[data-fig-toggle]");

    let w = 0, h = 0, k = 1, visible = false, raf = 0, last = 0;
    let t = 4 + Math.random() * 3, paused = reduced;
    let userYaw = 0, userPitch = 0, vYaw = 0, vPitch = 0, dragging = false, lastX = 0, lastY = 0, lastMove = 0, downX = 0, downY = 0;
    let inside = false, hover = 0, px = 0, py = 0, activeUntil = 0, drawn = false;
    const clicks = [];

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth; h = canvas.clientHeight; k = Math.min(w, h) * 0.5;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawn = false;
    };
    const wake = (ms = 1600) => { activeUntil = Math.max(activeUntil, performance.now() + ms); if (visible && !raf) raf = requestAnimationFrame(frame); };

    function frame(now) {
      raf = 0;
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      const animate = !paused;
      if (animate) t += dt;
      hover = damp(hover, inside && !dragging ? 1 : 0, 5, dt);
      if (!dragging) {
        userYaw += vYaw * dt; userPitch += vPitch * dt;
        vYaw = damp(vYaw, 0, 2.6, dt); vPitch = damp(vPitch, 0, 2.6, dt);
      }
      userPitch = clamp(model.pitch + userPitch, -1.25, 1.25) - model.pitch;
      const busy = animate || dragging || now < activeUntil || Math.abs(vYaw) + Math.abs(vPitch) > 0.002 || !drawn;
      if (busy) {
        const sway = reduced ? 0 : model.drift === "spin" ? t * 0.14 : 0.32 * Math.sin(t * 0.22);
        const yaw = model.yaw + userYaw + sway, pitch = model.pitch + userPitch;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        const view = (p) => { const x = p[0] * cy + p[2] * sy, z0 = -p[0] * sy + p[2] * cy; return [x, p[1] * cp - z0 * sp, p[1] * sp + z0 * cp]; };
        const unview = (v) => { const y = v[1] * cp + v[2] * sp, z0 = -v[1] * sp + v[2] * cp; return [v[0] * cy - z0 * sy, y, v[0] * sy + z0 * cy]; };
        ctx.clearRect(0, 0, w, h);
        dots(ctx, w, h, Math.min(w, h) / 14);
        model.frame(pen, t, dt, { hover, px, py, clicks, animate, pointer3: () => unview([px, py, 0]) });
        clicks.length = 0;
        flush(ctx, view, w / 2, h / 2, k);
        drawn = true;
      }
      if (visible && busy) raf = requestAnimationFrame(frame);
    }

    // pointer: hover reacts, drag orbits with inertia
    const local = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left - w / 2) / k, (h / 2 - (e.clientY - r.top)) / k]; };
    canvas.addEventListener("pointerenter", () => { inside = true; wake(); });
    canvas.addEventListener("pointerleave", () => { inside = false; wake(2200); });
    canvas.addEventListener("pointerdown", (e) => {
      dragging = true; lastX = downX = e.clientX; lastY = downY = e.clientY; lastMove = performance.now(); vYaw = vPitch = 0;
      canvas.setPointerCapture(e.pointerId); canvas.classList.add("is-dragging"); wake();
    });
    canvas.addEventListener("pointermove", (e) => {
      [px, py] = local(e);
      if (dragging) {
        const now = performance.now(), ddt = Math.max(0.008, (now - lastMove) / 1000);
        const dx = (e.clientX - lastX) * 0.012, dy = (e.clientY - lastY) * 0.012;
        userYaw += dx; userPitch += dy;
        vYaw = (dx / ddt) * 0.6; vPitch = (dy / ddt) * 0.6;
        lastX = e.clientX; lastY = e.clientY; lastMove = now;
      }
      wake();
    });
    const release = (e) => {
      if (!dragging) return;
      dragging = false; canvas.classList.remove("is-dragging");
      if (performance.now() - lastMove > 90) vYaw = vPitch = 0; // held still, so no fling
      if (e.type === "pointerup" && Math.hypot(e.clientX - downX, e.clientY - downY) < 4) clicks.push(1);
      wake(3000);
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("dblclick", () => { userYaw = userPitch = vYaw = vPitch = 0; wake(); });

    // keyboard, when the figure has focus
    canvas.addEventListener("keydown", (e) => {
      const kick = { ArrowLeft: [-1.6, 0], ArrowRight: [1.6, 0], ArrowUp: [0, -1.2], ArrowDown: [0, 1.2] }[e.key];
      if (kick) { vYaw += kick[0]; vPitch += kick[1]; }
      else if (e.key === " ") setPaused(!paused);
      else if (e.key === "0" || e.key === "Home") { userYaw = userPitch = vYaw = vPitch = 0; }
      else if (e.key === "Enter") clicks.push(1);
      else return;
      e.preventDefault(); e.stopPropagation(); wake();
    });

    // pause / play
    const setPaused = (p) => {
      paused = p;
      if (toggle) {
        toggle.setAttribute("aria-pressed", String(p));
        toggle.textContent = p ? "▶" : "II";
        toggle.setAttribute("aria-label", (p ? "Play " : "Pause ") + "the figure");
      }
      wake();
    };
    if (toggle) { toggle.addEventListener("click", () => setPaused(!paused)); setPaused(paused); }

    // the window: drag it by its title bar; it springs back on release
    const head = frameEl && frameEl.querySelector(".fig-head");
    if (head) {
      let ox = 0, oy = 0, sx = 0, sy = 0, held = false, spring = 0;
      const place = () => { frameEl.style.transform = ox || oy ? `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px)` : ""; };
      const back = (now) => {
        const dt = Math.min(0.05, (now - spring) / 1000); spring = now;
        ox = damp(ox, 0, 9, dt); oy = damp(oy, 0, 9, dt);
        if (Math.abs(ox) + Math.abs(oy) < 0.3) { ox = oy = 0; place(); return; }
        place(); requestAnimationFrame(back);
      };
      head.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        held = true; sx = e.clientX - ox; sy = e.clientY - oy; head.setPointerCapture(e.pointerId); frameEl.classList.add("is-held");
      });
      head.addEventListener("pointermove", (e) => { if (!held) return; ox = e.clientX - sx; oy = e.clientY - sy; place(); });
      const letGo = () => {
        if (!held) return;
        held = false; frameEl.classList.remove("is-held");
        if (reduced) { ox = oy = 0; place(); return; }
        spring = performance.now(); requestAnimationFrame(back);
      };
      head.addEventListener("pointerup", letGo); head.addEventListener("pointercancel", letGo);
    }

    size();
    new ResizeObserver(() => { size(); wake(200); }).observe(canvas);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) { last = 0; wake(200); } else { cancelAnimationFrame(raf); raf = 0; }
    }).observe(canvas);
  });
})();
