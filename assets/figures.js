// Interactive 3D geometric & optical-illusion illustrations for [ FIG. N ] windows.
//
// Uses a depth-sorted painter's-algorithm vector renderer: solid opaque faces
// tinted with --art-fg (synchronized with the live HSL hue cycle), crisp --ink
// hairlines, subtle directional facet shading, and vivid --highlight accents.
//
// Interactions per figure:
//   drag canvas            orbit in 3D with inertia (shows 10x badge while held)
//   double-click / [↺]     smoothly reset view
//   hover                  model reacts (parallax, explode, wave source, twist, IK)
//   click / Enter          triggers geometric morph / impulse / phase flip
//   arrow keys (focused)   orbit; Space pauses; 0 resets
//   drag title bar         move window; springs back on release
//   [II] button            pause / play
(() => {
  const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const root = document.documentElement;
  const damp = (a, b, lambda, dt) => b + (a - b) * Math.exp(-lambda * dt);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const lerp3 = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
  const smoothstep = (s, lo, hi) => {
    const x = clamp((s - lo) / (hi - lo), 0, 1);
    return x * x * (3 - 2 * x);
  };
  const rot = (v, k, a) => {
    const c = Math.cos(a), s = Math.sin(a), d = dot(k, v), x = cross(k, v);
    return [
      v[0] * c + x[0] * s + k[0] * d * (1 - c),
      v[1] * c + x[1] * s + k[1] * d * (1 - c),
      v[2] * c + x[2] * s + k[2] * d * (1 - c),
    ];
  };
  const X = [1, 0, 0], Y = [0, 1, 0], Z = [0, 0, 1];
  const LIGHT = norm([0.45, 0.78, 0.55]);

  const readPalette = () => {
    const s = root.style;
    const h = parseFloat(s.getPropertyValue("--hue"));
    const hue = Number.isFinite(h) ? h : 72;
    return {
      hue,
      ink: s.getPropertyValue("--ink") || "#1e1e1e",
      fg: s.getPropertyValue("--art-fg") || `hsl(${hue}deg, 40%, 96%)`,
      fgShade: `hsl(${hue}deg, 26%, 90%)`,
      fgDeep: `hsl(${hue}deg, 20%, 84%)`,
      hi: s.getPropertyValue("--highlight") || `hsl(${hue}deg, 80%, 70%)`,
      dot: "rgba(1, 22, 39, 0.2)",
    };
  };

  // --------------------------------------------------- painter's-algorithm pen
  const makePen = () => {
    const prims = [];
    const pen = {
      face(pts, o = {}) {
        prims.push({ k: 0, pts, fill: o.fill ?? "fg", stroke: o.stroke ?? "ink", alpha: o.alpha ?? 1, lw: o.lw ?? 0.95, dash: o.dash || null, layer: o.layer || 0, cull: !!o.cull, shade: !!o.shade });
      },
      line(a, b, o = {}) {
        prims.push({ k: 1, a, b, color: o.color ?? "ink", alpha: o.alpha ?? 1, lw: o.lw ?? 1, dash: o.dash ? (Array.isArray(o.dash) ? o.dash : [2, 3]) : null, layer: o.layer || 0 });
      },
      poly(pts, closed, o = {}) {
        for (let i = 0; i < pts.length - 1; i++) pen.line(pts[i], pts[i + 1], o);
        if (closed && pts.length > 2) pen.line(pts[pts.length - 1], pts[0], o);
      },
      circle(c, u, v, r, o = {}, n = 36) {
        const pts = [];
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2;
          pts.push(add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))));
        }
        if (o.fill) pen.face(pts, o);
        else pen.poly(pts, true, o);
      },
      arc(c, u, v, r, a0, a1, o = {}, n = 24) {
        const pts = [];
        for (let i = 0; i <= n; i++) {
          const a = a0 + (a1 - a0) * (i / n);
          pts.push(add(c, add(mul(u, Math.cos(a) * r), mul(v, Math.sin(a) * r))));
        }
        pen.poly(pts, false, o);
      },
      rect(c, u, v, hu, hv, o = {}) {
        const p = (a, b) => add(c, add(mul(u, a * hu), mul(v, b * hv)));
        const pts = [p(-1, -1), p(1, -1), p(1, 1), p(-1, 1)];
        if (o.fill) pen.face(pts, o);
        else pen.poly(pts, true, o);
      },
      solidBox(c, ax, ay, az, hx, hy, hz, o = {}) {
        const P = (i, j, k) => add(c, add(mul(ax, i * hx), add(mul(ay, j * hy), mul(az, k * hz))));
        const top = o.topFill ?? "fg", side = o.sideFill ?? "fgShade", front = o.frontFill ?? "fg";
        const base = { stroke: o.stroke ?? "ink", alpha: o.alpha ?? 1, lw: o.lw ?? 0.95, layer: o.layer || 0, cull: true };
        pen.face([P(-1, 1, -1), P(-1, 1, 1), P(1, 1, 1), P(1, 1, -1)], { ...base, fill: top });
        pen.face([P(-1, -1, 1), P(-1, -1, -1), P(1, -1, -1), P(1, -1, 1)], { ...base, fill: o.bottomFill ?? "fgDeep" });
        pen.face([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)], { ...base, fill: front });
        pen.face([P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)], { ...base, fill: o.backFill ?? side });
        pen.face([P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)], { ...base, fill: o.rightFill ?? side });
        pen.face([P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)], { ...base, fill: o.leftFill ?? side });
      },
      solidBeam(a, b, w, o = {}) {
        const d = norm(sub(b, a));
        const u = norm(cross(d, Math.abs(d[1]) < 0.9 ? Y : X));
        const v = cross(u, d);
        const dirs = [[1, 1], [-1, 1], [-1, -1], [1, -1]];
        const ring = (p) => dirs.map(([su, sv]) => add(p, add(mul(u, su * w), mul(v, sv * w))));
        const A = ring(a), B = ring(b);
        const fills = [o.topFill ?? "fg", o.sideFill ?? "fgShade", "fgDeep", o.sideFill ?? "fgShade"];
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          pen.face([A[i], A[j], B[j], B[i]], { fill: fills[i], stroke: o.stroke ?? "ink", lw: o.lw ?? 0.9, layer: o.layer || 0, cull: false, shade: true });
        }
        pen.face(A, { fill: o.capFill ?? "fgShade", stroke: o.stroke ?? "ink", lw: o.lw ?? 0.9, layer: o.layer || 0 });
        pen.face(B, { fill: o.capFill ?? "fg", stroke: o.stroke ?? "ink", lw: o.lw ?? 0.9, layer: o.layer || 0 });
      },
      solidCylinder(a, b, r, n = 14, o = {}) {
        const d = norm(sub(b, a));
        const u = norm(cross(d, Math.abs(d[1]) < 0.9 ? Y : X));
        const v = cross(u, d);
        const ring = (p) => Array.from({ length: n }, (_, i) => {
          const ang = (i / n) * Math.PI * 2;
          return add(p, add(mul(u, Math.cos(ang) * r), mul(v, Math.sin(ang) * r)));
        });
        const A = ring(a), B = ring(b);
        for (let i = 0; i < n; i++) {
          const j = (i + 1) % n;
          pen.face([A[i], A[j], B[j], B[i]], { fill: o.fill ?? "fg", stroke: o.stroke ?? "ink", lw: o.lw ?? 0.85, layer: o.layer || 0, shade: true });
        }
        pen.face(A, { fill: o.capA ?? o.capFill ?? "fgShade", stroke: o.stroke ?? "ink", lw: o.lw ?? 0.9, layer: o.layer || 0 });
        pen.face(B, { fill: o.capB ?? o.capFill ?? "fg", stroke: o.stroke ?? "ink", lw: o.lw ?? 0.9, layer: o.layer || 0 });
      },
      node(p, r, o = {}) {
        prims.push({ k: 2, p, r, fill: o.fill ?? "fg", stroke: o.stroke ?? "ink", alpha: o.alpha ?? 1, lw: o.lw ?? 1, layer: o.layer || 0 });
      },
    };

    const resolveColor = (c, pal) => {
      if (!c) return null;
      if (c === "ink") return pal.ink;
      if (c === "fg") return pal.fg;
      if (c === "fgShade") return pal.fgShade;
      if (c === "fgDeep") return pal.fgDeep;
      if (c === "hi") return pal.hi;
      return c;
    };

    const flush = (ctx, view, cx, cy, k, pal) => {
      const D = 3.8;
      const proj = (p) => {
        const q = view(p);
        const per = D / Math.max(0.6, D - q[2]);
        return [cx + q[0] * k * per, cy - q[1] * k * per, q[2], per, q];
      };

      const list = [];
      for (const item of prims) {
        if (item.k === 0) {
          const P = item.pts.map(proj);
          let zAvg = 0;
          for (let i = 0; i < P.length; i++) zAvg += P[i][2];
          zAvg /= P.length;
          if (item.cull && P.length >= 3) {
            const area = (P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[1][1] - P[0][1]) * (P[2][0] - P[0][0]);
            if (area > 0) continue;
          }
          let fillCol = resolveColor(item.fill, pal);
          if (item.shade && item.fill === "fg" && P.length >= 3) {
            const q0 = P[0][4], q1 = P[1][4], q2 = P[2][4];
            const n = norm(cross(sub(q1, q0), sub(q2, q0)));
            const ndl = Math.abs(dot(n, LIGHT));
            fillCol = ndl > 0.62 ? pal.fg : ndl > 0.3 ? pal.fgShade : pal.fgDeep;
          }
          list.push({ k: 0, z: zAvg + item.layer * 0.015, P, fillCol, strokeCol: resolveColor(item.stroke, pal), alpha: item.alpha, lw: item.lw, dash: item.dash });
        } else if (item.k === 1) {
          const A = proj(item.a), B = proj(item.b);
          const zAvg = (A[2] + B[2]) * 0.5;
          const depth = clamp(0.45 + 0.55 * (zAvg + 1) * 0.5, 0.25, 1);
          list.push({ k: 1, z: zAvg + item.layer * 0.015, A, B, col: resolveColor(item.color, pal), alpha: clamp(item.alpha * depth, 0, 1), lw: item.lw, dash: item.dash });
        } else {
          const P = proj(item.p);
          list.push({ k: 2, z: P[2] + item.layer * 0.015, P, r: Math.max(1.3, item.r * k * P[3]), fillCol: resolveColor(item.fill, pal), strokeCol: resolveColor(item.stroke, pal), alpha: item.alpha, lw: item.lw });
        }
      }

      list.sort((a, b) => a.z - b.z);

      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      for (const it of list) {
        if (it.alpha <= 0.01) continue;
        ctx.globalAlpha = it.alpha;
        if (it.k === 0) {
          ctx.beginPath();
          ctx.moveTo(it.P[0][0], it.P[0][1]);
          for (let i = 1; i < it.P.length; i++) ctx.lineTo(it.P[i][0], it.P[i][1]);
          ctx.closePath();
          if (it.fillCol) { ctx.fillStyle = it.fillCol; ctx.fill(); }
          if (it.strokeCol) {
            ctx.setLineDash(it.dash || []);
            ctx.strokeStyle = it.strokeCol;
            ctx.lineWidth = it.lw;
            ctx.stroke();
          }
        } else if (it.k === 1) {
          ctx.beginPath();
          ctx.moveTo(it.A[0], it.A[1]);
          ctx.lineTo(it.B[0], it.B[1]);
          ctx.setLineDash(it.dash || []);
          ctx.strokeStyle = it.col;
          ctx.lineWidth = it.lw;
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(it.P[0], it.P[1], it.r, 0, Math.PI * 2);
          if (it.fillCol) { ctx.fillStyle = it.fillCol; ctx.fill(); }
          if (it.strokeCol && it.r > 1.8) {
            ctx.setLineDash([]);
            ctx.strokeStyle = it.strokeCol;
            ctx.lineWidth = it.lw;
            ctx.stroke();
          }
        }
      }
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
      prims.length = 0;
    };

    return { pen, flush };
  };

  // ------------------------------------------------------------------ models
  const MODELS = {
    // Compact wireframe meridian globe for the hero badge (after stripe.dev)
    globe: () => ({
      yaw: 0.4, pitch: 0.34, drift: "spin", noGrid: true,
      frame(pen, t) {
        const R = 0.78;
        pen.node([0, 0, 0], R * 0.96, { fill: "fg", stroke: "ink", lw: 1.0, layer: -4 });
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI + t * 0.28;
          const u = [Math.cos(a), 0, Math.sin(a)];
          pen.circle([0, 0, 0], u, Y, R, { alpha: 0.72, lw: 0.85, layer: 1 }, 24);
        }
        for (const lat of [-0.45, 0, 0.45]) {
          const r = Math.sqrt(Math.max(0.01, R * R - lat * lat));
          pen.circle([0, lat, 0], X, Z, r, { alpha: lat === 0 ? 0.95 : 0.55, lw: 0.85, layer: 1 }, 24);
        }
        const ba = t * 0.28 + 1.1;
        const bx = Math.cos(ba) * R * 0.88, bz = Math.sin(ba) * R * 0.88;
        pen.node([bx, -0.34, bz], 0.14, { fill: "hi", stroke: "ink", lw: 0.9, layer: 4 });
      },
    }),

    // Home [ FIG. 1 ], Projects [ FIG. 2 ], Work [ FIG. 1 ]:
    // Chiral Blooming Geodesic Icosahedron — 20 solid triangular facets separate
    // radially along their face normals and twist like an optical origami iris,
    // revealing a counter-rotating --highlight core inside.
    // Hover opens the bloom; click triggers a snap-burst & cycles highlight mode.
    arm: () => {
      const phi = (1 + Math.sqrt(5)) / 2;
      const RAW_V = [
        [-1, phi, 0], [1, phi, 0], [-1, -phi, 0], [1, -phi, 0],
        [0, -1, phi], [0, 1, phi], [0, -1, -phi], [0, 1, -phi],
        [phi, 0, -1], [phi, 0, 1], [-phi, 0, -1], [-phi, 0, 1],
      ].map((v) => norm(v));
      const FACES = [
        [0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11],
        [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8],
        [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9],
        [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1],
      ];
      const CORE_V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const CORE_F = [
        [0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0],
        [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5],
      ];

      let bloom = 0.25, burst = 0, accentMode = 0, spin = 0;
      const rotEuler = (p, ax, ay, az) => rot(rot(rot(p, X, ax), Y, ay), Z, az);

      return {
        yaw: 0.42, pitch: 0.34, drift: "spin",
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) {
            burst = 1;
            accentMode = (accentMode + 1) % 3;
          }
          burst = damp(burst, 0, 3.2, dt);
          if (inp.animate || inp.hover > 0.01) spin += dt * (0.42 + inp.hover * 0.45);

          const autoWave = 0.5 - 0.5 * Math.cos(t * 0.78);
          const targetBloom = clamp(autoWave * 0.78 + inp.hover * 0.48 + burst * 0.55, 0, 1.15);
          bloom = damp(bloom, targetBloom, 5.2, dt);

          // Subtle orbital datum rings framing the geodesic silhouette
          const ringA = spin * 0.5;
          const uR = [Math.cos(ringA), 0, Math.sin(ringA)];
          const vR = [0, Math.cos(0.45), Math.sin(0.45)];
          pen.circle([0, 0, 0], uR, vR, 0.79, { dash: [2.5, 3], alpha: 0.3, lw: 0.8, layer: -3 }, 36);

          // Counter-rotating solid --highlight inner octahedron core
          const cRad = 0.33 + bloom * 0.05;
          const cVerts = CORE_V.map((v) => rotEuler(mul(v, cRad), -spin * 1.1, -spin * 1.6, spin * 0.6));
          for (const [a, b, c] of CORE_F) {
            pen.face([cVerts[a], cVerts[b], cVerts[c]], {
              fill: "hi", stroke: "ink", lw: 0.9, layer: -0.5,
            });
          }

          // 20 chiral blooming icosahedron facets
          const R = 0.56;
          const verts = RAW_V.map((v) => rotEuler(mul(v, R), spin * 0.35, spin * 0.55, 0));
          FACES.forEach(([ia, ib, ic], fi) => {
            const va = verts[ia], vb = verts[ib], vc = verts[ic];
            const center = mul(add(add(va, vb), vc), 1 / 3);
            const n = norm(center);
            // Radial explosion + chiral in-plane twist around each face's outward normal
            const lift = bloom * 0.24;
            const twist = bloom * (1.08 + inp.hover * 0.35);
            const scale = 1 - bloom * 0.14;
            const movedCenter = add(center, mul(n, lift));
            const xf = (v) => add(movedCenter, rot(mul(sub(v, center), scale), n, twist));

            const isHiFace =
              (accentMode === 1 && fi % 4 === 0) ||
              (accentMode === 2 && Math.abs(n[1]) > 0.72);

            pen.face([xf(va), xf(vb), xf(vc)], {
              fill: isHiFace ? "hi" : "fg",
              stroke: "ink",
              lw: 0.9,
              shade: !isHiFace,
              layer: 1,
            });
          });
        },
      };
    },

    // Home [ FIG. 2 ] & Blog [ FIG. 3 ]: 4D Tesseract (Rotating Hypercube Illusion).
    // Continuously rotates through the XW and YW 4th-dimensional planes so the inner
    // cube turns smoothly inside-out to become the outer cube.
    // Hover tilts ZW rotation; click triggers a 4D inversion pulse.
    rings: () => {
      const VERTS = [];
      for (let i = 0; i < 16; i++) {
        VERTS.push([
          i & 1 ? 1 : -1,
          i & 2 ? 1 : -1,
          i & 4 ? 1 : -1,
          i & 8 ? 1 : -1,
        ]);
      }
      const EDGES = [];
      for (let i = 0; i < 16; i++) {
        for (let b = 0; b < 4; b++) {
          const j = i ^ (1 << b);
          if (j > i) EDGES.push([i, j, b]);
        }
      }
      // 6 faces of the w = -1 cell and 6 faces of the w = +1 cell
      const CUBE_FACES = [
        [0, 1, 3, 2], [4, 5, 7, 6],
        [0, 1, 5, 4], [2, 3, 7, 6],
        [0, 2, 6, 4], [1, 3, 7, 5],
      ];

      let aXW = 0.4, aYW = 0.25, aZW = 0, dir = 1, boost = 0;
      const rot4 = (v, i, j, a) => {
        const c = Math.cos(a), s = Math.sin(a);
        const out = v.slice();
        out[i] = v[i] * c - v[j] * s;
        out[j] = v[i] * s + v[j] * c;
        return out;
      };

      return {
        yaw: 0.48, pitch: 0.34, drift: "sway",
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) { dir *= -1; boost = 1; }
          boost = damp(boost, 0, 3.2, dt);
          if (inp.animate || inp.hover > 0.01 || boost > 0.01) {
            const k = (1 + inp.hover * 0.75 + boost * 2.2) * dir;
            aXW += dt * 0.62 * k;
            aYW += dt * 0.36 * k;
          }
          aZW = damp(aZW, inp.hover > 0.01 ? inp.px * 1.1 : Math.sin(t * 0.35) * 0.35, 4.5, dt);

          const P3 = VERTS.map((v0) => {
            let v = rot4(v0, 0, 3, aXW);
            v = rot4(v, 1, 3, aYW);
            v = rot4(v, 2, 3, aZW);
            const wScale = 0.88 / (2.95 - v[3]);
            return [v[0] * wScale, v[1] * wScale, v[2] * wScale, v[3]];
          });

          // Translucent solid faces on the two opposing 3D cells (w = -1 vs w = +1)
          for (const offset of [0, 8]) {
            const isHiCell = offset === 8;
            for (const f of CUBE_FACES) {
              const pts = f.map((idx) => P3[idx + offset].slice(0, 3));
              const wAvg = f.reduce((s, idx) => s + P3[idx + offset][3], 0) * 0.25;
              pen.face(pts, {
                fill: isHiCell ? "hi" : "fg",
                stroke: "ink",
                alpha: isHiCell ? clamp(0.18 + (wAvg + 1) * 0.16, 0.14, 0.48) : 0.22,
                lw: 0.75,
                layer: isHiCell ? 0.4 : -0.4,
              });
            }
          }

          // All 32 hypercube edges: w-bridges dashed/accented, cell edges crisp solid
          for (const [i, j, axis] of EDGES) {
            const isW = axis === 3;
            const isHiEdge = (i >= 8 && j >= 8);
            pen.line(P3[i].slice(0, 3), P3[j].slice(0, 3), {
              color: isW ? "ink" : "ink",
              dash: isW ? [2.5, 2.5] : null,
              alpha: isW ? 0.55 : isHiEdge ? 0.98 : 0.75,
              lw: isHiEdge ? 1.25 : 0.95,
              layer: isHiEdge ? 1.5 : 0.8,
            });
          }

          // 16 4D vertex beads sized by their 4th-dimension proximity
          for (let i = 0; i < 16; i++) {
            const p = P3[i];
            const isHiV = i >= 8;
            const r = 0.024 + (p[3] + 1.2) * 0.011;
            pen.node(p.slice(0, 3), r, {
              fill: isHiV ? "hi" : "fg",
              stroke: "ink",
              lw: 0.9,
              layer: 2.5,
            });
          }
        },
      };
    },

    // Home Index [ FIG. 3 ]: Closed 1-Sided Möbius Loop <-> Trefoil Ribbon <-> Saddle.
    // Traveling --highlight wave glides continuously around the single twisted surface.
    // Hover modulates twist/wave; click morphs cleanly between 3 op-art forms.
    sweep: () => {
      let twist = 1, wave = 0;
      let mode = 0;
      let nextSwitch = 11;
      let weights = [1, 0, 0];
      let pulseAge = 9;

      const surfacePt = (m, i, N, s, tw, wv, t) => {
        if (m === 0) {
          // 0: Closed 1-sided Möbius torus band (half-twist over full 2*pi loop)
          const u = (i / N) * Math.PI * 2;
          const R = 0.56;
          const half = 0.21 * (1 + 0.14 * Math.sin(u * 2 + t * 0.9));
          const a = u * 0.5 + t * 0.45 + tw * 0.25;
          const r = R + s * half * Math.cos(a);
          const y = s * half * Math.sin(a) + wv * 0.22 * Math.sin(u * 2);
          return [Math.cos(u) * r, y, Math.sin(u) * r];
        }
        if (m === 1) {
          // 1: Classic Stripe-style linear twisted architectural ribbon
          const u = -1 + (2 * i) / N;
          const a = (3.0 + tw * 1.4) * u + t * 0.65;
          const L = 0.50 * (0.64 + 0.36 * Math.sin(u * 3.1 + t * 0.85));
          const yc = wv * 0.38 * Math.sin(u * Math.PI);
          return [u * 0.92, yc + s * Math.cos(a) * L, s * Math.sin(a) * L];
        }
        // 2: Hyperbolic paraboloid architectural saddle shell
        const u = -1 + (2 * i) / N;
        const v = s * 0.60;
        const phase = Math.cos(t * 0.7) * 0.52 + 0.14 + wv * 0.35;
        const y = (u * u - v * v * 1.4) * phase + 0.26 * u * v * Math.sin(t * 0.75 + tw * 0.3);
        return [u * 0.84, y, v];
      };

      return {
        yaw: 0.46, pitch: 0.46, drift: "sway",
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) {
            mode = (mode + 1) % 3;
            nextSwitch = t + 11.5;
            pulseAge = 0;
          } else if (inp.animate && t >= nextSwitch) {
            mode = (mode + 1) % 3;
            nextSwitch = t + 11.5;
            pulseAge = 0;
          }
          pulseAge += dt;

          for (let m = 0; m < 3; m++) weights[m] = damp(weights[m], m === mode ? 1 : 0, 4.5, dt);
          const wSum = weights[0] + weights[1] + weights[2] || 1;
          twist = damp(twist, inp.hover > 0.01 ? inp.px * 2.2 : 0, 4.5, dt);
          wave = damp(wave, inp.hover > 0.01 ? inp.py : 0, 4.5, dt);

          const N = 40;
          const ptsA = [], ptsB = [];
          for (let i = 0; i <= N; i++) {
            let pa = [0, 0, 0], pb = [0, 0, 0];
            for (let m = 0; m < 3; m++) {
              const wm = weights[m] / wSum;
              if (wm < 0.002) continue;
              pa = add(pa, mul(surfacePt(m, i, N, 1, twist, wave, t), wm));
              pb = add(pb, mul(surfacePt(m, i, N, -1, twist, wave, t), wm));
            }
            ptsA.push(pa);
            ptsB.push(pb);
          }

          const crest = ((t * 0.42) % 1) * N;
          for (let i = 0; i < N; i++) {
            const dCrest = Math.min(Math.abs(i - crest), N - Math.abs(i - crest));
            const isBeat = dCrest < 2.2 || (pulseAge < 0.65 && Math.abs(i - (pulseAge / 0.65) * N) < 2.5);
            pen.face([ptsA[i], ptsA[i + 1], ptsB[i + 1], ptsB[i]], {
              fill: isBeat ? "hi" : "fg",
              stroke: "ink",
              lw: 0.85,
              shade: !isBeat,
            });
          }
          for (let i = 0; i < N; i++) {
            pen.line(ptsA[i], ptsA[i + 1], { color: "ink", lw: 1.3, layer: 2 });
            pen.line(ptsB[i], ptsB[i + 1], { color: "ink", lw: 1.1, layer: 2 });
          }
        },
      };
    },

    // Projects [ FIG. 1 ]: Escher Nested Polyhedra Illusion (Outer Cube Frame +
    // Counter-Rotating Octahedron + Inner Highlight Cube breathing in phase).
    // Hover explodes the nested shells outward; click snaps a 90° phase flip.
    books: () => {
      const CUBE_V = [
        [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
        [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
      ];
      const CUBE_E = [
        [0, 1], [1, 2], [2, 3], [3, 0],
        [4, 5], [5, 6], [6, 7], [7, 4],
        [0, 4], [1, 5], [2, 6], [3, 7],
      ];
      const OCT_V = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
      const OCT_F = [
        [0, 2, 4], [4, 2, 1], [1, 2, 5], [5, 2, 0],
        [4, 3, 0], [1, 3, 4], [5, 3, 1], [0, 3, 5],
      ];

      let phase = 0, snapTarget = 0, snapCur = 0, explode = 0;
      const rotEuler = (p, ax, ay, az) => rot(rot(rot(p, X, ax), Y, ay), Z, az);

      return {
        yaw: 0.785, pitch: 0.615, drift: "sway", // classic isometric 45° / 35.26° Escher angle!
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) snapTarget += Math.PI * 0.5;
          snapCur = damp(snapCur, snapTarget, 5.5, dt);
          explode = damp(explode, inp.hover * 0.24, 5.0, dt);
          if (inp.animate) phase += dt * 0.55;

          const breath = 0.5 + 0.5 * Math.sin(phase * 1.4);
          const rOuter = 0.54 + explode * 0.24;
          const rMid = 0.45 + breath * 0.05;
          const rInner = 0.23 - breath * 0.025;

          // Outer architectural cube frame built from solid beveled beams
          const aO = phase * 0.35 + snapCur * 0.5;
          const oVerts = CUBE_V.map((v) => rotEuler(mul(v, rOuter), aO * 0.3, aO, 0));
          for (const [i, j] of CUBE_E) {
            pen.solidBeam(oVerts[i], oVerts[j], 0.024, {
              topFill: "fg", sideFill: "fgShade", lw: 0.85, layer: 0,
            });
          }
          for (const v of oVerts) {
            pen.node(v, 0.036, { fill: "fgShade", stroke: "ink", lw: 0.9, layer: 0.8 });
          }

          // Middle dual-polyhedron: counter-rotating translucent faceted octahedron
          const aM = -phase * 0.85 - snapCur;
          const mVerts = OCT_V.map((v) => rotEuler(mul(v, rMid), aM * 0.6, aM, aM * 0.4));
          for (const [a, b, c] of OCT_F) {
            pen.face([mVerts[a], mVerts[b], mVerts[c]], {
              fill: "fg", stroke: "ink", alpha: 0.48, lw: 0.9, shade: true, layer: 0.5,
            });
          }

          // Inner solid --highlight core cube spinning cleanly inside the dual shell
          const aI = phase * 1.4 + snapCur * 1.5;
          const ax = rotEuler(X, aI * 0.7, aI, aI * 0.3);
          const ay = rotEuler(Y, aI * 0.7, aI, aI * 0.3);
          const az = rotEuler(Z, aI * 0.7, aI, aI * 0.3);
          pen.solidBox([0, 0, 0], ax, ay, az, rInner, rInner, rInner, {
            topFill: "hi", frontFill: "hi", sideFill: "hi", rightFill: "hi", leftFill: "fgShade",
            lw: 1.0, layer: 1.6,
          });

          // Fine alignment diagonals tying the inner core to outer frame corners on breath peak
          for (let i = 0; i < 4; i++) {
            pen.line(oVerts[i], oVerts[i + 4], { dash: [2, 3], alpha: 0.22 + explode * 0.6, lw: 0.75, layer: -1 });
          }
        },
      };
    },

    // Projects [ FIG. 3 ]: Kinetic Wave-Interference Op-Art Tile Field.
    // A 7x7 suspended geometric lattice rippling from dual colliding harmonic waves,
    // with peaks flaring in --highlight. Hover steers one wave source; click drops a ripple.
    grid: () => {
      const N = 7;
      const ripples = [];
      let srcX = 0.35, srcZ = 0.25;

      return {
        yaw: 0.68, pitch: 0.54, drift: "sway",
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) ripples.push({ t0: t, x: inp.hover > 0.1 ? srcX : 0, z: inp.hover > 0.1 ? srcZ : 0 });
          while (ripples.length && t - ripples[0].t0 > 4.2) ripples.shift();

          if (inp.hover > 0.05) {
            const p3 = inp.pointer3();
            srcX = damp(srcX, clamp(p3[0], -0.7, 0.7), 6, dt);
            srcZ = damp(srcZ, clamp(p3[2], -0.7, 0.7), 6, dt);
          } else {
            srcX = damp(srcX, Math.cos(t * 0.65) * 0.42, 3, dt);
            srcZ = damp(srcZ, Math.sin(t * 0.52) * 0.42, 3, dt);
          }
          const src2X = -srcX * 0.85, src2Z = -srcZ * 0.85;

          const BASE = -0.34;
          const STEP = 0.21;
          const HALF = 0.082;

          // Subtle datum grid beneath the suspended tiles
          const span = ((N - 1) * 0.5) * STEP + 0.08;
          pen.rect([0, BASE, 0], X, Z, span, span, { fill: null, stroke: "ink", dash: [2, 3], alpha: 0.22, lw: 0.8, layer: -5 });

          const heightAt = (x, z) => {
            const d1 = Math.hypot(x - srcX, z - srcZ);
            const d2 = Math.hypot(x - src2X, z - src2Z);
            let h = 0.14 * Math.sin(d1 * 7.2 - t * 2.8) + 0.11 * Math.sin(d2 * 6.4 - t * 2.3);
            for (const rp of ripples) {
              const age = t - rp.t0;
              const dr = Math.hypot(x - rp.x, z - rp.z);
              const front = age * 0.85;
              h += 0.24 * Math.exp(-Math.pow((dr - front) * 4.5, 2)) * Math.exp(-age * 0.85);
            }
            return h;
          };

          for (let r = 0; r < N; r++) {
            for (let c = 0; c < N; c++) {
              const x = (c - (N - 1) * 0.5) * STEP;
              const z = (r - (N - 1) * 0.5) * STEP;
              const h = heightAt(x, z);
              const y = 0.04 + h;

              // Finite-difference local slope so each square tile tilts physically with the wave!
              const eps = 0.04;
              const dhx = (heightAt(x + eps, z) - heightAt(x - eps, z)) / (2 * eps);
              const dhz = (heightAt(x, z + eps) - heightAt(x, z - eps)) / (2 * eps);
              const u = norm([1, dhx * 0.85, 0]);
              const v = norm([0, dhz * 0.85, 1]);

              const isPeak = h > 0.145;
              const isTrough = h < -0.14;

              // Delicate vertical drop pin anchoring tile to the datum plane
              pen.line([x, BASE, z], [x, y - 0.01, z], { alpha: isPeak ? 0.5 : 0.2, lw: 0.75, layer: -2 });
              pen.rect([x, y, z], u, v, HALF, HALF, {
                fill: isPeak ? "hi" : isTrough ? "fgDeep" : "fg",
                stroke: "ink",
                lw: isPeak ? 1.05 : 0.85,
                shade: !isPeak && !isTrough,
                layer: 1 + h * 2,
              });
            }
          }
        },
      };
    },

    // Projects [ FIG. 4 ]: Faceted 3D Torus-Knot Optical Illusion.
    // Solid opaque square-tube knot whose over/under crossings occlude cleanly,
    // with --highlight rings gliding endlessly along the closed loop.
    // Hover twists the tube cross-section; click morphs between (2,3), (3,5), and (2,5) knots.
    flight: () => {
      const KNOTS = [
        { p: 2, q: 3, R: 0.44, r: 0.20 }, // classic trefoil
        { p: 3, q: 5, R: 0.43, r: 0.21 }, // cinquefoil star
        { p: 2, q: 5, R: 0.45, r: 0.19 }, // Solomon's 5-fold knot
      ];
      let mode = 0;
      let weights = [1, 0, 0];
      let nextSwitch = 11.5;
      let twistBias = 0;

      const knotAt = (k, u) => {
        const cp = Math.cos(k.p * u), sp = Math.sin(k.p * u);
        const cq = Math.cos(k.q * u), sq = Math.sin(k.q * u);
        const rad = k.R + k.r * cq;
        return [rad * cp, k.r * sq * 1.15, rad * sp];
      };

      return {
        yaw: 0.45, pitch: 0.56, drift: "spin",
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) {
            mode = (mode + 1) % KNOTS.length;
            nextSwitch = t + 11.5;
          } else if (inp.animate && t >= nextSwitch) {
            mode = (mode + 1) % KNOTS.length;
            nextSwitch = t + 11.5;
          }
          for (let m = 0; m < 3; m++) weights[m] = damp(weights[m], m === mode ? 1 : 0, 4.2, dt);
          const wSum = weights[0] + weights[1] + weights[2] || 1;
          twistBias = damp(twistBias, inp.hover * 2.4, 4.5, dt);

          const evalP = (u) => {
            let p = [0, 0, 0];
            for (let m = 0; m < 3; m++) {
              const wm = weights[m] / wSum;
              if (wm < 0.002) continue;
              p = add(p, mul(knotAt(KNOTS[m], u), wm));
            }
            return p;
          };

          const SEG = 56;
          const RAD = 0.088;
          const rings = [];
          for (let i = 0; i < SEG; i++) {
            const u = (i / SEG) * Math.PI * 2;
            const p = evalP(u);
            const pNext = evalP(u + 0.02);
            const pPrev = evalP(u - 0.02);
            const tang = norm(sub(pNext, pPrev));
            const ref = Math.abs(tang[1]) < 0.9 ? Y : X;
            const n0 = norm(cross(tang, ref));
            const b0 = cross(tang, n0);
            const spin = u * 2 + t * 0.9 + twistBias;
            const cs = Math.cos(spin), sn = Math.sin(spin);
            const n1 = add(mul(n0, cs), mul(b0, sn));
            const b1 = add(mul(b0, cs), mul(n0, -sn));
            rings.push([
              add(p, add(mul(n1, RAD), mul(b1, RAD))),
              add(p, add(mul(n1, -RAD), mul(b1, RAD))),
              add(p, add(mul(n1, -RAD), mul(b1, -RAD))),
              add(p, add(mul(n1, RAD), mul(b1, -RAD))),
            ]);
          }

          const head = ((t * (0.28 + inp.hover * 0.22)) % 1) * SEG;
          for (let i = 0; i < SEG; i++) {
            const j = (i + 1) % SEG;
            const A = rings[i], B = rings[j];
            // Three evenly spaced glowing bands gliding smoothly along the knot
            let lit = false;
            for (let b = 0; b < 3; b++) {
              const hPos = (head + (b * SEG) / 3) % SEG;
              const d = Math.min(Math.abs(i - hPos), SEG - Math.abs(i - hPos));
              if (d < 2.2) { lit = true; break; }
            }
            for (let f = 0; f < 4; f++) {
              const f2 = (f + 1) % 4;
              pen.face([A[f], A[f2], B[f2], B[f]], {
                fill: lit ? "hi" : "fg",
                stroke: "ink",
                lw: 0.78,
                shade: !lit,
              });
            }
          }
        },
      };
    },

    // Projects [ FIG. 5 ]: Vasarely / Op-Art Perspective Vortex Tunnel.
    // 12 concentric beveled frames stacked in depth with a propagating rotational
    // phase wave, creating an infinite spiraling optical-illusion corridor.
    // Hover shifts parallax vanishing point; click morphs polygon sides (4 -> 6 -> 3).
    page: () => {
      const SHAPES = [4, 6, 3];
      let shapeIdx = 0;
      let nextSwitch = 12;
      let offX = 0, offY = 0;
      let waveBurst = -9;

      return {
        yaw: 0.18, pitch: 0.14, drift: "sway",
        frame(pen, t, dt, inp) {
          if (inp.clicks.length) {
            shapeIdx = (shapeIdx + 1) % SHAPES.length;
            nextSwitch = t + 12;
            waveBurst = t;
          } else if (inp.animate && t >= nextSwitch) {
            shapeIdx = (shapeIdx + 1) % SHAPES.length;
            nextSwitch = t + 12;
            waveBurst = t;
          }

          offX = damp(offX, inp.hover > 0.01 ? inp.px * 0.24 : Math.sin(t * 0.55) * 0.08, 5, dt);
          offY = damp(offY, inp.hover > 0.01 ? inp.py * 0.24 : Math.cos(t * 0.45) * 0.06, 5, dt);

          const LAYERS = 12;
          const SIDES = SHAPES[shapeIdx];
          const pulsePos = ((t * 0.55) % 1) * LAYERS;
          const burstAge = t - waveBurst;

          for (let li = 0; li < LAYERS; li++) {
            const f = li / (LAYERS - 1); // 0 = back deep inside, 1 = front aperture
            const z = -0.82 + f * 1.52;
            const rOut = 0.22 + f * 0.58;
            const rIn = rOut * 0.80;
            // Spiral twist wave travels continuously from back to front
            const twist = Math.sin(t * 1.15 - f * 3.4) * 0.72 + f * 0.65 + (SIDES === 4 ? Math.PI * 0.25 : 0);
            const cx = offX * (1 - f) * 1.4;
            const cy = offY * (1 - f) * 1.4;

            const dPulse = Math.min(Math.abs(li - pulsePos), LAYERS - Math.abs(li - pulsePos));
            const isBurst = burstAge >= 0 && burstAge < 0.85 && Math.abs(li - (burstAge / 0.85) * LAYERS) < 1.3;
            const isHi = dPulse < 0.9 || isBurst;

            const outer = [], inner = [];
            for (let s = 0; s < SIDES; s++) {
              const a = twist + (s / SIDES) * Math.PI * 2;
              const ca = Math.cos(a), sa = Math.sin(a);
              outer.push([cx + ca * rOut, cy + sa * rOut, z]);
              inner.push([cx + ca * rIn, cy + sa * rIn, z]);
            }

            const baseFill = isHi ? "hi" : li % 2 === 0 ? "fg" : "fgShade";
            for (let s = 0; s < SIDES; s++) {
              const s2 = (s + 1) % SIDES;
              pen.face([outer[s], outer[s2], inner[s2], inner[s]], {
                fill: baseFill,
                stroke: "ink",
                lw: isHi ? 1.05 : 0.82,
                layer: li * 0.2,
              });
            }
          }

          // Focal vanishing beacon deep at the core of the tunnel
          pen.node([offX * 1.5, offY * 1.5, -0.92], 0.042, { fill: "hi", stroke: "ink", lw: 0.95, layer: -2 });
        },
      };
    },
  };

  // ------------------------------------------------------------- canvas frames
  const drawDotGrid = (ctx, w, h, step, color) => {
    ctx.fillStyle = color;
    for (let y = step * 0.5; y < h; y += step) {
      for (let x = step * 0.5; x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 0.85, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  };

  document.querySelectorAll("canvas[data-fig]").forEach((canvas) => {
    const make = MODELS[canvas.dataset.fig];
    if (!make) return;
    const model = make();
    const { pen, flush } = makePen();
    const ctx = canvas.getContext("2d");
    const frameEl = canvas.closest(".fig");
    const toggle = frameEl && frameEl.querySelector("[data-fig-toggle]");
    const resetBtn = frameEl && frameEl.querySelector("[data-fig-reset]");

    let w = 0, h = 0, k = 1, visible = false, raf = 0, last = 0;
    let t = 4 + Math.random() * 3, paused = reduced;
    let userYaw = 0, userPitch = 0, vYaw = 0, vPitch = 0, resetting = false;
    let dragging = false, lastX = 0, lastY = 0, lastMove = 0, downX = 0, downY = 0;
    let inside = false, hover = 0, px = 0, py = 0, activeUntil = 0, drawn = false;
    const clicks = [];

    const size = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      w = canvas.clientWidth; h = canvas.clientHeight;
      if (!w || !h) return;
      k = Math.min(w, h) * 0.52;
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawn = false;
    };
    const wake = (ms = 1600) => {
      activeUntil = Math.max(activeUntil, performance.now() + ms);
      if (visible && !raf) raf = requestAnimationFrame(frame);
    };
    const startReset = () => {
      resetting = true; vYaw = vPitch = 0; wake(1800);
    };

    function frame(now) {
      raf = 0;
      const dt = Math.min(0.05, (now - (last || now)) / 1000); last = now;
      const animate = !paused;
      const fast = dragging && !model.noGrid;
      if (frameEl) frameEl.classList.toggle("is-fast", fast);
      if (animate) t += dt * (fast ? 2.2 : 1);
      hover = damp(hover, inside && !dragging ? 1 : 0, 5.5, dt);

      if (resetting) {
        userYaw = damp(userYaw, 0, 7, dt);
        userPitch = damp(userPitch, 0, 7, dt);
        if (Math.abs(userYaw) + Math.abs(userPitch) < 0.004) { userYaw = userPitch = 0; resetting = false; }
      } else if (!dragging) {
        userYaw += vYaw * dt; userPitch += vPitch * dt;
        vYaw = damp(vYaw, 0, 2.5, dt); vPitch = damp(vPitch, 0, 2.5, dt);
      }
      userPitch = clamp(model.pitch + userPitch, -1.25, 1.25) - model.pitch;

      const busy = animate || dragging || resetting || now < activeUntil || Math.abs(vYaw) + Math.abs(vPitch) > 0.002 || !drawn;
      if (busy && w > 0 && h > 0) {
        const pal = readPalette();
        const sway = reduced ? 0 : model.drift === "spin" ? t * 0.16 : 0.3 * Math.sin(t * 0.24);
        const yaw = model.yaw + userYaw + sway, pitch = model.pitch + userPitch;
        const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
        const view = (p) => { const x = p[0] * cy + p[2] * sy, z0 = -p[0] * sy + p[2] * cy; return [x, p[1] * cp - z0 * sp, p[1] * sp + z0 * cp]; };
        const unview = (v) => { const y = v[1] * cp + v[2] * sp, z0 = -v[1] * sp + v[2] * cp; return [v[0] * cy - z0 * sy, y, v[0] * sy + z0 * cy]; };

        ctx.clearRect(0, 0, w, h);
        if (!model.noGrid) drawDotGrid(ctx, w, h, Math.max(16, Math.min(w, h) / 13), pal.dot);
        model.frame(pen, t, dt, { hover, px, py, clicks, animate, fast, pointer3: () => unview([px, py, 0]) });
        clicks.length = 0;
        flush(ctx, view, w / 2, h / 2, k, pal);
        drawn = true;
      }
      if (visible && busy) raf = requestAnimationFrame(frame);
    }

    const local = (e) => {
      const r = canvas.getBoundingClientRect();
      return [(e.clientX - r.left - w / 2) / k, (h / 2 - (e.clientY - r.top)) / k];
    };
    canvas.addEventListener("pointerenter", () => { inside = true; wake(); });
    canvas.addEventListener("pointerleave", () => { inside = false; wake(2200); });
    canvas.addEventListener("pointerdown", (e) => {
      if (model.noGrid) return;
      resetting = false; dragging = true;
      lastX = downX = e.clientX; lastY = downY = e.clientY;
      lastMove = performance.now(); vYaw = vPitch = 0;
      canvas.setPointerCapture(e.pointerId); canvas.classList.add("is-dragging"); wake();
    });
    canvas.addEventListener("pointermove", (e) => {
      [px, py] = local(e);
      if (dragging) {
        const now = performance.now(), ddt = Math.max(0.008, (now - lastMove) / 1000);
        const dx = (e.clientX - lastX) * 0.012, dy = (e.clientY - lastY) * 0.012;
        userYaw += dx; userPitch += dy;
        vYaw = (dx / ddt) * 0.55; vPitch = (dy / ddt) * 0.55;
        lastX = e.clientX; lastY = e.clientY; lastMove = now;
      }
      wake();
    });
    const release = (e) => {
      if (!dragging) return;
      dragging = false; canvas.classList.remove("is-dragging");
      if (frameEl) frameEl.classList.remove("is-fast");
      if (performance.now() - lastMove > 90) vYaw = vPitch = 0;
      if (e.type === "pointerup" && Math.hypot(e.clientX - downX, e.clientY - downY) < 4) clicks.push(1);
      wake(3000);
    };
    canvas.addEventListener("pointerup", release);
    canvas.addEventListener("pointercancel", release);
    canvas.addEventListener("dblclick", startReset);

    canvas.addEventListener("keydown", (e) => {
      const kick = { ArrowLeft: [-1.7, 0], ArrowRight: [1.7, 0], ArrowUp: [0, -1.2], ArrowDown: [0, 1.2] }[e.key];
      if (kick) { resetting = false; vYaw += kick[0]; vPitch += kick[1]; }
      else if (e.key === " ") setPaused(!paused);
      else if (e.key === "0" || e.key === "Home") startReset();
      else if (e.key === "Enter") clicks.push(1);
      else return;
      e.preventDefault(); e.stopPropagation(); wake();
    });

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
    if (resetBtn) { resetBtn.addEventListener("click", startReset); }

    // Draggable window title bar that springs smoothly back on release
    const head = frameEl && frameEl.querySelector(".fig-head");
    if (head) {
      let ox = 0, oy = 0, sx = 0, sy = 0, held = false, spring = 0;
      const place = () => { frameEl.style.transform = ox || oy ? `translate(${ox.toFixed(1)}px, ${oy.toFixed(1)}px)` : ""; };
      const back = (now) => {
        const dt = Math.min(0.05, (now - spring) / 1000); spring = now;
        ox = damp(ox, 0, 9.5, dt); oy = damp(oy, 0, 9.5, dt);
        if (Math.abs(ox) + Math.abs(oy) < 0.3) { ox = oy = 0; place(); return; }
        place(); requestAnimationFrame(back);
      };
      head.addEventListener("pointerdown", (e) => {
        if (e.target.closest("button")) return;
        held = true; sx = e.clientX - ox; sy = e.clientY - oy;
        head.setPointerCapture(e.pointerId); frameEl.classList.add("is-held");
      });
      head.addEventListener("pointermove", (e) => {
        if (!held) return;
        ox = e.clientX - sx; oy = e.clientY - sy; place();
      });
      const letGo = () => {
        if (!held) return;
        held = false; frameEl.classList.remove("is-held");
        if (reduced) { ox = oy = 0; place(); return; }
        spring = performance.now(); requestAnimationFrame(back);
      };
      head.addEventListener("pointerup", letGo);
      head.addEventListener("pointercancel", letGo);
    }

    size();
    new ResizeObserver(() => { size(); wake(200); }).observe(canvas);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) { last = 0; wake(300); } else { cancelAnimationFrame(raf); raf = 0; }
    }).observe(canvas);
  });

  // ------------------------------------------------ Tetris pixel "Dev" hero
  document.querySelectorAll("svg[data-pixel-dev]").forEach((svg) => {
    if (reduced) return;
    const pieces = Array.from(svg.querySelectorAll("[data-tp]")).map((el, idx) => {
      const wave = Number(el.dataset.tp) || 0;
      const isHi = el.classList.contains("pixel-dev-hi");
      // Stagger pieces slightly within each bottom-to-top stacking wave
      const dropStart = wave * 0.34 + (idx % 3) * 0.08;
      const dropDur = 0.56;
      const clearStart = 5.4 + wave * 0.14 + (idx % 3) * 0.04;
      const clearDur = 0.42;
      return { el, isHi, dropStart, dropDur, clearStart, clearDur };
    });
    const CYCLE = 6.55;
    let t0 = performance.now();
    let visible = true;
    let raf = 0;

    const tick = (now) => {
      raf = 0;
      const elapsed = ((now - t0) / 1000) % CYCLE;
      for (const p of pieces) {
        let dy = 0;
        let active = false;
        if (elapsed < p.dropStart) {
          dy = -11;
        } else if (elapsed < p.dropStart + p.dropDur) {
          const u = (elapsed - p.dropStart) / p.dropDur;
          // Discrete integer Tetris grid steps dropping from -10 -> 0
          dy = -Math.ceil((1 - u) * 10);
          active = true;
        } else if (elapsed < p.clearStart) {
          dy = 0;
        } else if (elapsed < p.clearStart + p.clearDur) {
          const u = (elapsed - p.clearStart) / p.clearDur;
          dy = Math.ceil(u * 11);
        } else {
          dy = 11;
        }
        p.el.setAttribute("transform", dy ? `translate(0 ${dy})` : "");
        if (!p.isHi) {
          // Briefly tint actively falling pieces or leave crisp ink; keep D-right permanently --highlight
          p.el.style.opacity = dy <= -11 || dy >= 11 ? "0" : "1";
          p.el.style.fill = active && dy === -1 ? "var(--highlight)" : "";
        } else {
          p.el.style.opacity = dy <= -11 || dy >= 11 ? "0" : "1";
        }
      }
      if (visible) raf = requestAnimationFrame(tick);
    };

    const replay = () => {
      t0 = performance.now();
      if (visible && !raf) raf = requestAnimationFrame(tick);
    };
    const wrap = svg.closest(".pixel-dev") || svg;
    wrap.addEventListener("click", replay);

    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible && !raf) raf = requestAnimationFrame(tick);
      else if (!visible && raf) { cancelAnimationFrame(raf); raf = 0; }
    }).observe(svg);
  });
})();
