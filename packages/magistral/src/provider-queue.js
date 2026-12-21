/** Process-local FIFO per concrete provider resource, not a COP PacketClaim.
 * One active slot per key; cancel waiting work without consuming a slot.
 * The executor owns release, including response consumption and accounting.
 * No authority, budget, provider fallback or new work identity is created here.
 */
export function createProviderQueue() {
  const queues = new Map();
  function drain(key, queue) {
    if (queue.active) return;
    const entry = queue.waiting.shift();
    if (!entry) {
      queues.delete(key);
      return;
    }
    entry.signal?.removeEventListener("abort", entry.cancel);
    queue.active = true;
    let released = false;
    entry.resolve({
      queue_position: entry.position,
      waited_ms: Date.now() - entry.started,
      release() {
        if (released) return;
        released = true;
        queue.active = false;
        drain(key, queue);
      },
    });
  }
  async function acquire(key, { signal, onEnqueued = () => {} } = {}) {
    if (
      typeof key !== "string" ||
      !key ||
      typeof onEnqueued !== "function" ||
      (signal !== undefined && !(signal instanceof AbortSignal))
    )
      throw new TypeError("invalid_provider_queue_request");
    signal?.throwIfAborted();
    let queue = queues.get(key);
    if (!queue) {
      queue = { active: false, waiting: [] };
      queues.set(key, queue);
    }
    return new Promise((resolve, reject) => {
      const position = Number(queue.active) + queue.waiting.length;
      const entry = { resolve, position, started: Date.now(), signal };
      const remove = (error) => {
        const index = queue.waiting.indexOf(entry);
        if (index < 0) return;
        queue.waiting.splice(index, 1);
        signal?.removeEventListener("abort", entry.cancel);
        reject(error);
        drain(key, queue);
      };
      entry.cancel = () => remove(signal.reason);
      queue.waiting.push(entry);
      signal?.addEventListener("abort", entry.cancel, { once: true });
      try {
        if (position > 0) onEnqueued({ queue_position: position });
      } catch (error) {
        remove(error);
        return;
      }
      if (signal?.aborted) entry.cancel();
      else drain(key, queue);
    });
  }
  return Object.freeze({ acquire });
}
