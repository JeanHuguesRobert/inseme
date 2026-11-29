import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import { COP_VERSION } from "../src/message.js";
import { validateCopMessage } from "../src/validation.js";
import {
  createContinuationDescriptor,
  buildContinuationResumeMessage,
} from "../src/continuation.js";
import { resumeContinuationAndSend } from "../src/call.js";

const continuation = createContinuationDescriptor({
  resumeTo: "cop://fixture/target/1/inox",
  resumeIntent: "fixture.inox.wake",
  correlationId: "resume-version-regression",
  state: { snapshot: "sha256:fixture", ip: 14 },
});

test("continuation resumption uses the current COP version and passes the validator", () => {
  const original = structuredClone(continuation);
  const triggeringEvent = { type: "input.ready" };
  const message = buildContinuationResumeMessage({ continuation, triggeringEvent });
  assert.equal(validateCopMessage(message), true);
  assert.equal(message.cop_version, COP_VERSION);
  assert.equal(message.correlation_id, continuation.correlationId);
  assert.equal(message.to, continuation.resumeTo);
  assert.equal(message.intent, continuation.resumeIntent);
  assert.equal(message.payload.resumedContinuationId, continuation.continuationId);
  assert.deepEqual(message.payload.state, continuation.state);
  assert.deepEqual(message.payload.triggeringEvent, triggeringEvent);
  assert.equal(message.metadata.continuation.isResumption, true);
  assert.deepEqual(continuation, original);
});

test("resumeContinuationAndSend reaches an HTTP COP receiver using the current validator", async () => {
  let received;
  const server = createServer(async (req, res) => {
    try {
      assert.equal(req.method, "POST");
      assert.equal(req.url, "/cop");
      let body = "";
      for await (const chunk of req) body += chunk;
      received = JSON.parse(body);
      validateCopMessage(received);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ accepted: received.payload.resumedContinuationId }));
    } catch (error) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: error.message }));
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const result = await resumeContinuationAndSend({
      continuation,
      from: "cop://fixture/source/1/inox",
      baseUrl: "http://127.0.0.1:" + server.address().port,
    });
    assert.equal(result.ok, true, result.error);
    assert.equal(received.cop_version, COP_VERSION);
    assert.deepEqual(received.payload.state, continuation.state);
    assert.equal(result.response.accepted, continuation.continuationId);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
