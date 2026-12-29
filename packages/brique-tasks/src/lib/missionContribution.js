// Adapt an already resolved, instance-local Tasks mission to the existing
// Contributive Service. No campaign store, participant identity or task state
// is created here. The caller must resolve binding from trusted instance data,
// never from the contribution form.
import { getMetadata } from "../../../cop-host/src/lib/metadata.js";

export function resolveMissionProject(project, mission) {
  if (
    !project?.id ||
    !mission?.id ||
    getMetadata(project, "type") !== "task_project" ||
    getMetadata(mission, "type") !== "mission" ||
    getMetadata(project, "isDeleted", false) ||
    getMetadata(mission, "isDeleted", false)
  ) {
    throw new Error("Invalid Tasks project or mission");
  }
  const direct = getMetadata(project, "linked_mission_id");
  const inverse = getMetadata(mission, "linked_task_project_ids", []);
  // Survey stored a forward link and an optional inverse link. The direct
  // link wins over a stale inverse; never infer a link from matching names.
  if (direct ? direct !== mission.id : !Array.isArray(inverse) || !inverse.includes(project.id)) {
    throw new Error("Mission not linked to this project");
  }
  return { projectId: project.id, missionGroupId: mission.id };
}

/**
 * Submit one voluntary declaration via the existing registrar. request is
 * an injected transport bound to the configured registrar (path, method, body)
 * returning its parsed JSON or throwing for non-success HTTP responses.
 * binding is resolved server-side from the instance configuration; no
 * management credential is needed for contribution.
 */
export async function submitMissionContribution({
  instanceId,
  binding,
  project,
  mission,
  message,
  request,
}) {
  const local = resolveMissionProject(project, mission);
  if (
    !instanceId ||
    binding?.instanceId !== instanceId ||
    binding.projectId !== local.projectId ||
    binding.missionGroupId !== local.missionGroupId ||
    !binding.campaignId ||
    !binding.missionId ||
    !binding.copyId
  ) {
    throw new Error("No matching situated contribution binding");
  }
  if (typeof message !== "string" || !message.trim()) {
    throw new Error("Empty contribution");
  }

  const { campaign, missions } = await request(
    "/campaigns/" + encodeURIComponent(binding.campaignId),
    "GET"
  );
  if (
    campaign?.id !== binding.campaignId ||
    campaign.status !== "active" ||
    !missions?.some((entry) => entry.id === binding.missionId)
  ) {
    throw new Error("Campaign or mission unavailable");
  }
  const { copy } = await request("/copies/" + encodeURIComponent(binding.copyId), "GET");
  if (
    copy?.id !== binding.copyId ||
    copy.campaign_id !== binding.campaignId ||
    copy.mission_id !== binding.missionId ||
    copy.status === "revoked"
  ) {
    throw new Error("Copy does not belong to the situated mission");
  }

  // Never retry automatically: the service does not yet expose a contribution
  // idempotency key and a lost response may follow a successful write.
  const receipt = await request("/contributions", "POST", {
    copy_id: binding.copyId,
    message,
  });
  if (!receipt?.id || receipt.status !== "pending") {
    throw new Error("Unexpected contribution receipt; outcome not established");
  }
  // A receipt attests intake, not identity, commitment, completion, review,
  // publication, or resource valuation. Preserve the registrar reference.
  return {
    ...local,
    instanceId,
    campaignId: binding.campaignId,
    missionId: binding.missionId,
    copyId: binding.copyId,
    contributionId: receipt.id,
    status: receipt.status,
    notice: receipt.notice,
  };
}
