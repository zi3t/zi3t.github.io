# Six lessons for real-time robot control

When you build a teleoperated control loop for a multi-axis robot arm, the hard part is rarely getting the arm to move on the first day. The hard part is everything that happens around month six: subtle drift near singularities, a mode flag that means four different things at four different layers, a queue that delivers a stale setpoint right after a stop, or a safety monitor that only logs when something goes wrong.

Stepping back to design a clean set of reusable Rust libraries for future robotics projects, six engineering lessons stood out. Every one of them maps directly to a concrete pattern you can enforce from line one.

## 1. A 1 kHz control loop is not a distributed microservice

It is tempting to structure an internal robot controller like a web pipeline: a socket thread pushes into a broker queue, which feeds a frame decoder, which feeds a decoder thread, which feeds a state estimator, which feeds the control loop. Each stage runs on its own periodic timer with a bounded FIFO queue in between.

In distributed web services, brokers and FIFO queues buy durability and throughput. Inside a single-host 1 kHz robot controller, they buy you phase-alignment latency, extra mutex hops, and stale backlogs.

For continuous sensor measurements and operator setpoints, **latest-value semantics beat FIFO queues**:

- Use a conflating mailbox (or lock-free triple buffer) for joint state and teleop commands so the control loop always reads the freshest sample instead of draining history.
- Keep blocking I/O completely off the hot path: no `println!`, no per-message log flushes, and no `thread::sleep()` pacing on the same thread that drains incoming replies.
- Write external state snapshots atomically (write to a sibling temp file, then `rename`) so visualizers never observe half-truncated files.

## 2. Make illegal states and units unrepresentable

Control loops grow organically. First there is `armed`, then `homing`, then `pivot_mode`, then `fault_latched`, then `shutting_down`. Before long, the tick function is an implicit priority cascade over ten orthogonal booleans, and changing one branch silently breaks another.

The same thing happens on the wire and in config files: millimetre link lengths sneak into a metre kinematic chain, or an enum byte means one thing as a command opcode and another as a mode payload.

In Rust, push both problems into the type system:

```rust
pub enum ControllerMode<const N: usize> {
    Disarmed,
    Homing { target: [Radians; N] },
    CartesianTeleop,
    PivotTeleop { pivot_base: Vector3<f64> },
    FaultHold { fault: FaultKind },
    Shutdown,
}
```

Each state owns only the data that is valid while that state is active. You cannot accidentally run pivot kinematics without a captured pivot point, and a monotonic fault latch guarantees a lower-severity warning can never overwrite a critical fault.

## 3. Fail closed at the human and network boundaries

Teleoperation has two unforgiving boundaries: the human controller and the network link.

On the human side, toggle-to-arm inputs and unhandled window focus events are traps. If an operator loses window focus while holding a stick, regaining focus must never resume motion automatically. A safe teleop state machine enforces four rules unconditionally:

1. **Hold-to-run deadman:** emit motion only while the deadman is actively held and the UI has focus.
2. **Focus-loss & STOP latch:** drop immediately into `LatchedStop`.
3. **Neutral-axis reset:** refuse to leave `LatchedStop` until every stick/key returns inside deadzone and the deadman is released.
4. **Mode-switch zeroing:** switching reference frames (`Base` ↔ `EndEffector`) zeroes output for that tick so a held input is never reinterpreted mid-move.

On the network side, default to loopback (`127.0.0.1`), never wildcard `0.0.0.0`, validate explicit little-endian/big-endian fields with a CRC and a monotonic sequence guard, and separate non-blocking `WouldBlock` (`EAGAIN`) backpressure from genuine `LinkError` failures. Finally, make ACK trackers closed-loop: a timed-out command should surface `Retry(key)` or `TimedOut(key)` to the state machine, not just increment a counter printed at shutdown.

## 4. Do not cut corners in control math

Four numerical shortcuts show up repeatedly in prototype controllers and only bite under real motion:

- **Damped null-space leakage.** Near a singularity, damped least squares (DLS) replaces $J^+$ with $J_\lambda^+$. If you then build a null-space projector as $I - J_\lambda^+ J$ and feed a secondary task (like joint-limit pushback) into it, damping makes $I - J_\lambda^+ J \neq 0$ even on a non-redundant 6-DOF arm—leaking uncommanded motion straight into the primary task at zero input. Build the range projector from the **undamped** active singular vectors $V_r$ of a direct SVD of $J$ (which also avoids squaring the condition number in $J^T J$).
- **Fixed nominal `dt`.** Integrating targets with a hardcoded loop period decouples motion speed from wall time whenever the OS stalls. Always integrate with clamped actual elapsed monotonic `dt`.
- **Rate-dependent Kalman noise.** Adding a constant process noise matrix $Q$ per packet makes filter tuning change whenever polling cadence changes. Scale continuous white-noise acceleration properly with $\Delta t, \Delta t^2, \Delta t^3, \Delta t^4$, update covariance in **Joseph form** so $P$ stays symmetric positive-definite, and propagate forward between slower sensor packets.
- **Soft geometric constraints.** If a task requires a tight pivot or keep-out boundary, treat it as a first-class constraint (hard priority Jacobian or explicit velocity filter that blocks inward penetration while preserving full-speed escape), never a loosely tuned proportional chase.

```rust
// Joseph form preserves symmetry and positive-definiteness under rounding:
// P = (I - K H) P (I - K H)^T + K R K^T
let i_kh = Matrix2::identity() - gain * obs;
self.p = i_kh * self.p * i_kh.transpose() + (gain * gain.transpose()) * meas_var;
```

## 5. Prove invariants and faults—never mask flakes

High unit-test line coverage feels reassuring, but hand-picked happy-path cases miss boundary regressions—and wrapping flaky CI tests in automatic retries hides real timing races.

A tighter pyramid pairs four layers with zero retry masking:

1. **Property-based tests (`proptest`):** assert invariants over hundreds of randomized sequences—any single flipped bit in a wire frame is rejected, `DeadmanFsm` never outputs motion while unfocused, forward-kinematics rotations stay orthonormal, analytic Jacobians match central finite differences, DLS never leaks secondary pushback on 6-DOF, and Kalman covariance stays positive-definite across irregular `dt`.
2. **Deterministic fault injection:** drive the control loop against a mock plant that injects stale timestamps, soft-limit breaches, overspeed, I/O errors, and multi-second stalls, verifying that every fault latches and invokes `safe_stop()`.
3. **Closed-loop simulation tests:** run the full codec → deadman → control loop → simulated plant pipeline end to end in CI.
4. **Strict static gates:** `rustfmt`, `clippy::pedantic -D warnings`, and `forbid(unsafe_code)` on pure logic crates.

## 6. Know where host software ends

Even a memory-safe, zero-allocation controller running on a general-purpose Linux scheduler has a hard ceiling. Software deadmen stop running the instant a host freezes or receives `SIGKILL`, and unbraked actuators drop under gravity when power is cut.

Separating pure control logic into `#![no_std]` crates (`wire-codec`, `safe-teleop`, `joseph-kf`, `kin-ik`) from OS real-time scheduling and transport (`rt-kernel`, `rt-io`) keeps the boundary sharp: the same framing and safety types compile on Linux with `PREEMPT_RT` (`SCHED_FIFO` + `mlockall`) and on an independent microcontroller watchdog backed by hardware Safe Torque Off and mechanical brakes.

The general rule: split monoliths into small, single-purpose libraries with zero unnecessary coupling, encode your safety invariants in types and property tests, and let the hardware handle the failures software cannot survive.
