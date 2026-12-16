# Porting robot-arm kinematics to C without changing a digit

[Arm](/arm/) is a six-axis robot arm you drive from the keyboard in the browser. The viewer is C11 and raylib compiled to WebAssembly. The kinematics started life in Rust, moved to JavaScript, and finally to C. Each port had one rule: the numbers must not change.

## A fixture is the specification

Before porting anything, I recorded what the existing code does. `kinematics.fixture.json` holds forward-kinematics rows (joint angles in, link frames and the tool point out) and jogging runs (a start pose, a twist, and checkpoints of where the joints should be after each step).

A small Node script, `gen-fixture.mjs`, turns that JSON into a C header. JavaScript number strings round-trip exactly, so C reads the same doubles the JavaScript saw.

The C tests then hold the port to tight tolerances:

```c
close_to(out.links, FK[r].links, 42, 1e-12, "links");
close_to(out.tcp, FK[r].tcp, 3, 1e-12, "tcp");
close_to(&out.trust, &FK[r].trust[mode], 1, 1e-9, "trust");
```

The JavaScript reference runs against the same fixture with `node --test`, so both implementations answer to one source of truth.

## Matching round-off, not just maths

At 1e-12, being mathematically right is not enough; the rounding has to match too. `Math.hypot` is the clearest case. V8 does not compute it as `sqrt(x*x + y*y + z*z)`: it scales by the largest component and uses a Kahan-compensated sum. So the C port does the same:

```c
// Math.hypot as V8 computes it (scaled, Kahan-compensated sum), so lengths
// round the same way as the JS this was ported from.
static double js_hypot(const double *v, int n) {
  double max = 0;
  for (int i = 0; i < n; i += 1) {
    if (isinf(v[i])) return INFINITY;
    if (isnan(v[i])) return NAN;
    if (fabs(v[i]) > max) max = fabs(v[i]);
  }
  if (max == 0) return 0;
  double sum = 0, compensation = 0;
  for (int i = 0; i < n; i += 1) {
    double r = v[i] / max, summand = r * r - compensation, preliminary = sum + summand;
    compensation = (preliminary - sum) - summand;
    sum = preliminary;
  }
  return sqrt(sum) * max;
}
```

Loop order matters for the same reason. The header says it plainly: loops follow the JavaScript, and the Rust before it, so results match to round-off.

## Staying calm near a singularity

Jogging asks the arm to move its tool along a direction. Near a singularity the Jacobian loses rank and a naive inverse sends the joints flying. The solver uses damped least squares: it finds the smallest singular value among the free directions and raises the damping as that value falls between two thresholds, with a smoothstep so there is no sudden jump.

```c
static double smoothstep(double sigma) {
  if (!isfinite(sigma)) return 0;
  double x = fmin(1, fmax(0, (sigma - STOP_SIGMA) / (WARN_SIGMA - STOP_SIGMA)));
  return x * x * (3 - 2 * x);
}
```

Every jog step also keeps joints inside their limits and caps joint speed, and the tests check both: no joint may move faster than its share of the speed limit in one step.

## What the tests check

- Forward kinematics for every recorded pose, in both position-only and full-orientation modes.
- The analytic Jacobian checked against central finite differences of the forward kinematics, column by column.
- Joint-limit and speed-cap behaviour on recorded jogging runs, not just single poses.

The general point: when you port numerical code, write down what "the same" means before you start, as data, and make the new code prove it.
