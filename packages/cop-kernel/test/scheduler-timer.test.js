import test from "node:test";
import assert from "node:assert/strict";
import { COPScheduler } from "../src/scheduler.js";

test("an early timer wake rearms without dispatching before resumeAfter", async (t) => {
  let now = Date.now();
  const timers = [];
  const events = [];
  t.mock.method(Date, "now", () => now);
  t.mock.method(globalThis, "setTimeout", (fn, delay) => {
    timers.push({ fn, delay });
    return timers.length;
  });
  const scheduler = new COPScheduler({ publish: (event) => events.push(event) });
  const continuationId = "early-timer";
  scheduler.register({
    continuationId,
    resumeTo: "*",
    conditions: {
      resumeAfter: new Date(now + 20).toISOString(),
    },
  });
  now += 19;
  await timers[0].fn();
  assert.equal(events.filter((e) => e.type === "cop.continuation.resume").length, 0);
  assert.equal(timers.length, 2);
  assert.equal(timers[1].delay, 1);
  now += 1;
  await timers[1].fn();
  assert.equal(events.filter((e) => e.type === "cop.continuation.resume").length, 1);
  assert.equal(scheduler.pending.size, 0);
});
