import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { observeChildExit } from "../src/lifecycle.js";

test("observes a real cooperative child exit", async () => {
  const child = spawn(process.execPath, ["-e", "process.stdin.once('data',()=>process.exit(0))"], {
    stdio: ["pipe", "ignore", "ignore"],
  });
  const result = observeChildExit(child, 3000);
  child.stdin.write("stop");
  assert.deepEqual(await result, { state: "exited", code: 0, signal: null });
});
test("timeout reports without killing; explicit escalation observes SIGKILL", async () => {
  const child = spawn(process.execPath, ["-e", "setInterval(()=>{},1000)"], { stdio: "ignore" });
  try {
    assert.deepEqual(await observeChildExit(child, 50), { state: "timeout" });
    assert.equal(child.exitCode, null);
    assert.equal(child.signalCode, null);
    assert.equal(child.listenerCount("exit"), 0);
    const result = observeChildExit(child, 3000);
    child.kill("SIGKILL");
    assert.deepEqual(await result, { state: "exited", code: null, signal: "SIGKILL" });
  } finally {
    if (child.exitCode == null && child.signalCode == null) child.kill("SIGKILL");
  }
});
