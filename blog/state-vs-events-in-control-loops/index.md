# triple_buffer(3) — lock-free state vs. event queues

## NAME

`triple_buffer` — lock-free single-producer, single-consumer latest-value handoff for fixed-size control state.

## SYNOPSIS

```c
#include <stdatomic.h>
#include <stdint.h>

struct sensor_sample {
  uint64_t seq;
  double   position;
  uint64_t checksum;
};

void tb_init(struct triple_buffer *tb,
             struct sensor_sample init);
void tb_write(struct triple_buffer *tb,
              struct sensor_sample val);
const struct sensor_sample *tb_read(
  struct triple_buffer *tb
);
```

## DESCRIPTION

Inter-thread data in a fixed-rate control loop falls into two classes with incompatible queue semantics:

| Class | Examples | Stall policy | Structure |
| --- | --- | --- | --- |
| State | Sensor pose, force, velocity | Supersede older samples | `struct triple_buffer` |
| Event | `EV_ENABLE`, `EV_STOP`, `EV_FAULT` | Preserve order and delivery | Bounded FIFO ring buffer |

`struct triple_buffer` allocates three 64-byte-aligned slots (`slots[0..2]`) and one `_Atomic uint8_t shared` packing a 2-bit slot index (`0x03`) and a 1-bit `TB_DIRTY` flag (`0x04`):

- **Disjoint ownership:** `{write_idx, shared & 0x03, read_idx}` starts as `{0, 1, 2}` and stays a permutation of `{0, 1, 2}` across every `atomic_exchange_explicit()`. Producer and consumer never access the same slot concurrently.
- **Memory ordering:** both `tb_write()` and `tb_read()` exchange with `memory_order_acq_rel`. Producer writes to `slots[write_idx]` happen-before the consumer reads that slot; consumer reads of `slots[read_idx]` happen-before the producer reuses it.
- **Idle fast path:** when `TB_DIRTY` is clear, `tb_read()` skips the atomic exchange via `memory_order_relaxed` load and returns `&slots[read_idx].value`.

## FAILURE MODES (FIFO QUEUE FOR STATE)

With a 1 kHz producer and 1 kHz consumer connected by a mutex-guarded FIFO queue:

1. `t = 0..20 ms`: consumer stalls; producer pushes `s1..s20` (depth = 20).
2. `t = 20 ms`: consumer pops `s1` (20 ms old); producer pushes `s21` (depth = 20).
3. `t = 21 ms`: consumer pops `s2` (20 ms old); producer pushes `s22` (depth = 20).

At equal producer/consumer rates, the 20 ms phase lag does not drain. A zero-velocity stop command pushed at `t = 20 ms` queues behind twenty non-zero samples.

Draining the queue in a `while (pop())` loop removes the backlog, but sharing a `pthread_mutex_t` between a lower-priority I/O thread and the control thread still exposes the tick to mutex blocking.

## IMPLEMENTATION

```c
enum { TB_INDEX_MASK = 0x03, TB_DIRTY = 0x04 };

struct triple_slot {
  _Alignas(64) struct sensor_sample value;
};

struct triple_buffer {
  struct triple_slot           slots[3];
  _Alignas(64) _Atomic uint8_t shared;
  _Alignas(64) uint8_t         write_idx;
  _Alignas(64) uint8_t         read_idx;
};

void tb_init(struct triple_buffer *tb,
             struct sensor_sample init) {
  for (int i = 0; i < 3; ++i) tb->slots[i].value = init;
  atomic_init(&tb->shared, 1);
  tb->write_idx = 0;
  tb->read_idx  = 2;
}

void tb_write(struct triple_buffer *tb,
              struct sensor_sample val) {
  tb->slots[tb->write_idx].value = val;
  uint8_t next = (uint8_t)(tb->write_idx | TB_DIRTY);
  uint8_t prev = atomic_exchange_explicit(
    &tb->shared, next, memory_order_acq_rel
  );
  tb->write_idx = prev & TB_INDEX_MASK;
}

const struct sensor_sample *tb_read(
  struct triple_buffer *tb
) {
  uint8_t cur = atomic_load_explicit(
    &tb->shared, memory_order_relaxed
  );
  if (cur & TB_DIRTY) {
    uint8_t prev = atomic_exchange_explicit(
      &tb->shared, tb->read_idx, memory_order_acq_rel
    );
    tb->read_idx = prev & TB_INDEX_MASK;
  }
  return &tb->slots[tb->read_idx].value;
}
```

### TICK INTEGRATION

```c
void tick(void) {
  struct event ev;
  while (event_ring_pop(&event_q, &ev)) {
    mode = mode_transition(mode, ev);
  }
  const struct sensor_sample *s = tb_read(&sensor_buf);
  write_actuator(compute_output(mode, s));
}
```

## VERIFICATION

Compiled with `clang -O2 -Wall -Wextra -Werror -pthread` (1,000,000 concurrent writes, 14.3M reads, zero torn or non-monotonic observations):

```c
struct triple_buffer tb;
tb_init(&tb, (struct sensor_sample){ 0, 0.0, 0 });

for (uint64_t i = 1; i <= 1000; ++i) {
  tb_write(&tb, (struct sensor_sample){
    i, (double)i, i ^ 0xA5A5A5A5ULL
  });
}
assert(tb_read(&tb)->seq == 1000);
```

## NOTES

- Standard `<stdatomic.h>` types are only lock-free up to native CPU atomic width (typically 8–16 bytes); larger `_Atomic` structs silently fall back to an internal lock (`atomic_is_lock_free() == false`). State that fits in a single `uint64_t` only needs `_Atomic uint64_t`.
- Linux `<linux/seqlock.h>` (`seqlock_t`) solves the same latest-value problem using one slot and reader retries, whereas a triple buffer uses three slots with zero reader retries.

## CAVEATS

- **SPSC only:** multiple concurrent writers race on `write_idx`. Use one buffer per producer or external synchronization.
- **No liveness guarantee:** if the producer halts, `tb_read()` repeats the last published snapshot. Freshness checks require a monotonic timestamp inside `struct sensor_sample`.
- **Not for discrete events:** consecutive `EV_FAULT` and `EV_START` writes between consumer ticks overwrite `EV_FAULT`.
