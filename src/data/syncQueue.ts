/** Serialize sync requests and coalesce requests received in flight into one follow-up.
 * Returning only the in-flight promise would miss food saved after its outbox read.
 */
export function createSyncQueue() {
  let running: Promise<void> | null = null;
  let next: (() => Promise<void>) | null = null;
  return function request(work: () => Promise<void>): Promise<void> {
    next = work;
    if (running) return running;
    running = (async () => {
      while (next) {
        const current = next;
        next = null;
        await current();
      }
    })().finally(() => {
      running = null;
      // A request can arrive in the microtask between loop completion and cleanup.
      if (next) { const pending = next; next = null; return request(pending); }
    });
    return running;
  };
}
