import assert from "node:assert/strict";
import test from "node:test";
import { createProviderQueue } from "../src/provider-queue.js";

test("FIFO per resource, independent keys, release is idempotent", async () => {
  const q = createProviderQueue();
  const a = await q.acquire("account-a");
  const order = [];
  const b = q.acquire("account-a").then((slot) => {
    order.push("b");
    return slot;
  });
  const c = q.acquire("account-a").then((slot) => {
    order.push("c");
    return slot;
  });
  const other = await q.acquire("account-b");
  assert.deepEqual(order, []);
  assert.equal(other.queue_position, 0);
  a.release();
  a.release();
  const second = await b;
  assert.equal(second.queue_position, 1);
  assert.deepEqual(order, ["b"]);
  second.release();
  const third = await c;
  assert.equal(third.queue_position, 2);
  assert.deepEqual(order, ["b", "c"]);
  third.release();
  other.release();
  const idle = await q.acquire("account-a");
  assert.equal(idle.queue_position, 0);
  idle.release();
});

test("expired queued work is removed without delaying the following work", async () => {
  const q = createProviderQueue();
  const a = await q.acquire("account");
  const c = new AbortController();
  const b = q.acquire("account", { signal: c.signal });
  const rejected = assert.rejects(b, { name: "AbortError" });
  const next = q.acquire("account");
  c.abort();
  await rejected;
  await assert.rejects(q.acquire("account", { signal: c.signal }), { name: "AbortError" });
  a.release();
  const slot = await next;
  slot.release();
  const idle = await q.acquire("account");
  assert.equal(idle.queue_position, 0);
  idle.release();
});

test("observer failure cannot strand a queue", async () => {
  const q = createProviderQueue();
  const a = await q.acquire("account");
  await assert.rejects(
    q.acquire("account", {
      onEnqueued() {
        throw Error("observer");
      },
    }),
    /observer/
  );
  const b = q.acquire("account");
  a.release();
  const slot = await b;
  slot.release();
});
