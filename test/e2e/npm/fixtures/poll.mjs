// The installed CLI fixtures use spawnSync. Bound each call and the gap
// before the next one by the same deadline.
export function* pollTimeouts(budget) {
  const deadline = Date.now() + budget;
  const pause = new Int32Array(new SharedArrayBuffer(4));
  for (;;) {
    const remaining = deadline - Date.now();
    if (remaining <= 0) return;
    yield remaining;
    Atomics.wait(pause, 0, 0, Math.min(100, deadline - Date.now()));
  }
}
