import test from "node:test";
import assert from "node:assert/strict";
import {
  mailDispatchPresentation,
  mailThreadLink,
} from "../src/pages/principalAgentMailPresentation.js";
const thread = "a".repeat(64),
  route = "b".repeat(64),
  receipt = "read:fixture-mail-01";
test("recognizes dispatches and links only known sections", () => {
  const text = JSON.stringify({ profile: "cop.mail-dispatch/v1", thread, route, receipt });
  assert.deepEqual(mailDispatchPresentation(text), { thread, route, receipt });
  assert.equal(mailThreadLink(thread, "receipt"), "/cop/agent/mail?thread=" + thread + "#receipt");
  assert.equal(mailThreadLink(thread, "https://example.test"), null);
  assert.equal(mailThreadLink("https://example.test"), null);
  assert.equal(mailDispatchPresentation(text.replace(receipt, "read:<script>")), null);
  assert.equal(mailDispatchPresentation("not JSON"), null);
});
