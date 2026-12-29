import test from "node:test";
import assert from "node:assert/strict";
import {
  resolveMissionProject,
  submitMissionContribution,
} from "../src/lib/missionContribution.js";

const project = { id: "p", metadata: { type: "task_project", linked_mission_id: "m" } };
const mission = { id: "m", metadata: { type: "mission" } };
const binding = {
  instanceId: "corte",
  projectId: "p",
  missionGroupId: "m",
  campaignId: "campaign",
  missionId: "mission",
  copyId: "copy",
};
function fixture(overrides = {}) {
  const calls = [];
  const request = async (path, method, body) => {
    calls.push({ path, method, body });
    if (path === "/campaigns/campaign")
      return {
        campaign: { id: "campaign", status: "active", ...overrides.campaign },
        missions: [{ id: "mission" }],
      };
    if (path === "/copies/copy")
      return {
        copy: {
          id: "copy",
          campaign_id: "campaign",
          mission_id: "mission",
          status: "declared",
          ...overrides.copy,
        },
      };
    if (path === "/contributions") return { id: "receipt", status: "pending" };
    throw new Error("Unexpected request");
  };
  return {
    calls,
    input: { instanceId: "corte", project, mission, binding, message: "Observation", request },
  };
}

test("historical Survey links: forward or inverse, no stale inverse overriding a direct link", () => {
  assert.deepEqual(resolveMissionProject(project, mission), {
    projectId: "p",
    missionGroupId: "m",
  });
  const inverse = { ...mission, metadata: { type: "mission", linked_task_project_ids: ["p"] } };
  assert.deepEqual(
    resolveMissionProject({ id: "p", metadata: { type: "task_project" } }, inverse),
    { projectId: "p", missionGroupId: "m" }
  );
  assert.throws(() =>
    resolveMissionProject(
      { ...project, metadata: { ...project.metadata, linked_mission_id: "other" } },
      inverse
    )
  );
  assert.throws(() =>
    resolveMissionProject(project, { ...mission, metadata: { type: "mission", isDeleted: true } })
  );
  assert.throws(() => resolveMissionProject(project, { ...mission, metadata: { type: "group" } }));
});

test("one voluntary contribution yields the existing registrar receipt, not a task completion", async () => {
  const { input, calls } = fixture();
  const receipt = await submitMissionContribution(input);
  assert.equal(receipt.contributionId, "receipt");
  assert.equal(receipt.status, "pending");
  assert.equal(receipt.instanceId, "corte");
  assert.deepEqual(calls[2], {
    path: "/contributions",
    method: "POST",
    body: { copy_id: "copy", message: "Observation" },
  });
  for (const key of ["actorId", "commitmentId", "completion", "cost"]) {
    assert.equal(Object.hasOwn(receipt, key), false);
  }
});

test("instance, campaign and copy mismatches never submit a contribution", async () => {
  const wrongScope = fixture();
  await assert.rejects(submitMissionContribution({ ...wrongScope.input, instanceId: "national" }));
  assert.equal(wrongScope.calls.length, 0);
  for (const overrides of [
    { campaign: { status: "paused" } },
    { copy: { campaign_id: "other" } },
    { copy: { mission_id: "other" } },
    { copy: { status: "revoked" } },
  ]) {
    const { input, calls } = fixture(overrides);
    await assert.rejects(submitMissionContribution(input));
    assert.equal(
      calls.some(({ method }) => method === "POST"),
      false
    );
  }
});

test("ambiguous response does not trigger a retry", async () => {
  const { input, calls } = fixture();
  const request = async (...args) => {
    if (args[1] === "POST") {
      calls.push({ method: "POST" });
      throw new Error("response lost");
    }
    return input.request(...args);
  };
  await assert.rejects(submitMissionContribution({ ...input, request }), /response lost/);
  assert.equal(calls.filter(({ method }) => method === "POST").length, 1);
});
