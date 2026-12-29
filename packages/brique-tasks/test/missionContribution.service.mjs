// Explicit cross-repository Reality Test against the existing local service:
// CONTRIBUTIVE_SERVICE_MODULE=/absolute/path/server.mjs node --test .../missionContribution.service.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { submitMissionContribution } from "../src/lib/missionContribution.js";

test("Tasks project to actual generic registrar receipt, with distinct civic instances", async () => {
  const { makeServer } = await import(pathToFileURL(process.env.CONTRIBUTIVE_SERVICE_MODULE).href);
  const dir = mkdtempSync(join(tmpdir(), "tasks-campaign-fixture-"));
  const server = makeServer({ dbPath: join(dir, "test.sqlite"), mailInbox: "" });
  try {
    await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
    const base = "http://127.0.0.1:" + server.address().port + "/3code/api";
    async function request(path, method = "GET", body, token) {
      const response = await fetch(base + path, { method,
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(token ? { "x-management-token": token } : {}) },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      const value = await response.json();
      if (!response.ok) throw new Error(response.status + " " + value.error);
      return value;
    }
    async function setup(instanceId) {
      const project = { id: instanceId + "-project", metadata: { type: "task_project",
        linked_mission_id: instanceId + "-mission" } };
      const mission = { id: instanceId + "-mission", metadata: { type: "mission" } };
      const campaign = await request("/campaigns", "POST", { title: "Fixture " + instanceId });
      const token = campaign.management_token;
      const m = await request("/missions", "POST", { campaign_id: campaign.id,
        title: "Observer un végétal fictif" }, token);
      await request("/campaigns/" + campaign.id + "/activate", "POST", {}, token);
      const copy = await request("/copies", "POST", { campaign_id: campaign.id,
        mission_id: m.id, title: "Appel fictif" });
      return { instanceId, project, mission, token, binding: { instanceId,
        projectId: project.id, missionGroupId: mission.id, campaignId: campaign.id,
        missionId: m.id, copyId: copy.id } };
    }
    const a = await setup("corte-fixture");
    const b = await setup("national-fixture");
    const message = "Observation fictive, sans identité ni validation scientifique";
    const receipt = await submitMissionContribution({ ...a, message, request });
    assert.equal(receipt.status, "pending");
    assert.equal(receipt.instanceId, a.instanceId);
    const path = "/campaigns/" + a.binding.campaignId + "/contributions";
    await assert.rejects(request(path), /403/);
    const stored = await request(path, "GET", undefined, a.token);
    assert.equal(stored.contributions.length, 1);
    assert.equal(stored.contributions[0].id, receipt.contributionId);
    assert.equal(stored.contributions[0].message, message);
    assert.equal(stored.contributions[0].status, "pending");
    assert.deepEqual((await request("/copies/" + a.binding.copyId)).contributions, []);
    await assert.rejects(submitMissionContribution({ ...a, message, request,
      binding: { ...a.binding, copyId: b.binding.copyId } }), /Copy does not belong/);
    await assert.rejects(submitMissionContribution({ ...a, message, request,
      binding: b.binding }), /No matching situated/);
    const other = await request("/campaigns/" + b.binding.campaignId + "/contributions",
      "GET", undefined, b.token);
    assert.deepEqual(other.contributions, []);
    await request("/contributions/" + receipt.contributionId + "/review", "POST",
      { status: "accepted" }, a.token);
    assert.equal((await request("/copies/" + a.binding.copyId)).contributions[0].id, receipt.contributionId);
    assert.equal(receipt.status, "pending"); // intake receipt is not a mutable completion.
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  }
});
