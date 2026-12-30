import test from "node:test";
import assert from "node:assert/strict";
import { createSituatedTaskObject } from "../src/lib/taskCreation.js";
const instance = {
  instanceId: "10000000-0000-4000-8000-000000000001",
  supabaseUrl: "https://fixture.invalid",
  supabaseAnonKey: "fixture-key",
};
const id = "30000000-0000-4000-8000-000000000001";
const session = {
  access_token: "fixture-bearer",
  user: { id: "actor", email: "user@example.invalid" },
};
const request = { instance, session, kind: "mission", id, data: { title: "Fixture" } };
const receipt = { id, instance_id: instance.instanceId, kind: "mission", status: "created" };

test("client uses situated scope and fixed existing token; same object ID on retry", async () => {
  const bodies = [];
  const fetcher = async (url, options) => {
    assert.equal(url.href, "https://fixture.invalid/rest/v1/rpc/civic_tasks_create");
    assert.equal(options.headers.Authorization, "Bearer fixture-bearer");
    assert.equal(options.headers.apikey, "fixture-key");
    bodies.push(JSON.parse(options.body));
    return Response.json(receipt);
  };
  assert.deepEqual(await createSituatedTaskObject({ ...request, fetcher }), receipt);
  assert.deepEqual(await createSituatedTaskObject({ ...request, fetcher }), receipt);
  assert.deepEqual(bodies, [
    {
      p_instance_id: instance.instanceId,
      p_id: id,
      p_kind: "mission",
      p_parent_id: null,
      p_data: { title: "Fixture" },
    },
    bodies[0],
  ]);
});
test("no success on missing or mismatched receipt; informative RPC refusal", async () => {
  for (const result of [
    { ...receipt, instance_id: "wrong" },
    { ...receipt, id: "other" },
    { ...receipt, status: "pending" },
  ]) {
    await assert.rejects(
      createSituatedTaskObject({ ...request, fetcher: async () => Response.json(result) }),
      /Reçu de création non confirmé/
    );
  }
  await assert.rejects(
    createSituatedTaskObject({
      ...request,
      fetcher: async () =>
        Response.json({ message: "project_membership_required" }, { status: 403 }),
    }),
    /membre de ce projet/
  );
  await assert.rejects(
    createSituatedTaskObject({
      ...request,
      session: null,
      fetcher: async () => assert.fail("unexpected fetch"),
    }),
    /compte personnel/
  );
});
