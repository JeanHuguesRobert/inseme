import test from "node:test";
import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import {
  createReadlineCogitor,
  createStopRequestPacket,
  createControlPacket,
  sendPacketToStream,
} from "../src/stdio.js";

test("cooperative stop preserves first reason and keeps the input open", async () => {
  const input = new PassThrough();
  const calls = [];
  const proc = await createReadlineCogitor(input, {
    onStop: (graceful, pkt) => calls.push(pkt.payload.reason),
  });
  sendPacketToStream(input, createStopRequestPacket({ reason: false }));
  sendPacketToStream(input, createStopRequestPacket({ reason: "second" }));
  assert.equal(proc.shouldStop, true);
  assert.equal(proc.stopReason, false);
  assert.deepEqual(calls, [false]);
  assert.equal(proc.closed, false);
  proc.close();
  assert.equal(proc.closed, true);
  input.destroy();
});

test("non-graceful stop in payload invokes kill hook, not cooperative stop", async () => {
  const input = new PassThrough();
  let stops = 0,
    kills = 0;
  const proc = await createReadlineCogitor(input, { onStop: () => stops++, onKill: () => kills++ });
  sendPacketToStream(input, createControlPacket("stop", { graceful: false, reason: "forced" }));
  assert.equal(proc.shouldStop, true);
  assert.equal(proc.closed, true);
  assert.equal(stops, 0);
  assert.equal(kills, 1);
  proc.stop(false);
  assert.equal(kills, 1);
  input.destroy();
});

test("explicit escalation preserves original reason and invokes kill exactly once", async () => {
  const input = new PassThrough();
  let stops = 0,
    kills = 0;
  const proc = await createReadlineCogitor(input, { onStop: () => stops++, onKill: () => kills++ });
  proc.stop(true, null);
  proc.stop(true, "second");
  proc.stop(false, "urgent");
  proc.stop(false);
  assert.equal(proc.stopReason, null);
  assert.equal(stops, 1);
  assert.equal(kills, 1);
  assert.equal(proc.closed, true);
  input.destroy();
});
