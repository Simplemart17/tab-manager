/**
 * Decides whether something that keeps failing may be tried again yet.
 *
 * `record(false)` closes the gate for `baseMs`, then twice as long after
 * each further failure, up to `maxMs`; `record(true)` opens it again.
 */
export function createRetryGate({ baseMs = 5000, maxMs = 5 * 60 * 1000, now = Date.now } = {}) {
  let failures = 0;
  let closedUntil = 0;
  return {
    isOpen: () => now() >= closedUntil,
    record(ok) {
      if (ok) {
        failures = 0;
        closedUntil = 0;
        return;
      }
      failures += 1;
      closedUntil = now() + Math.min(maxMs, baseMs * 2 ** (failures - 1));
    },
  };
}
