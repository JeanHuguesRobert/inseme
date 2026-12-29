import { getMetadata } from "../../../cop-host/src/lib/metadata.js";
import { resolveMissionProject } from "./missionContribution.js";

const GROUP_COLUMNS = "id,instance_id,name,description,created_at,metadata,visibility";
const POST_COLUMNS = "id,instance_id,group_id,content,created_at,metadata,visibility";
const PAGE_SIZE = 200;

function requireScope(instanceId) {
  if (typeof instanceId !== "string" || !instanceId) {
    throw new Error("Instance non résolue");
  }
}

async function allRows(query) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await query()
      .order("id")
      .range(offset, offset + PAGE_SIZE - 1);
    if (error || !Array.isArray(data)) throw new Error("Données de projets indisponibles");
    rows.push(...data);
    if (data.length < PAGE_SIZE) return rows;
  }
}

function scopedPublic(row, instanceId) {
  return (
    row?.instance_id === instanceId &&
    row.visibility === "public" &&
    !getMetadata(row, "isDeleted", false)
  );
}

export async function readTaskDirectory(client, instanceId) {
  requireScope(instanceId);
  const groups = await allRows(() =>
    client
      .from("groups")
      .select(GROUP_COLUMNS)
      .eq("instance_id", instanceId)
      .eq("visibility", "public")
      .in("metadata->>type", ["mission", "task_project"])
  );
  const local = groups.filter((row) => scopedPublic(row, instanceId));
  return {
    missions: local.filter((row) => getMetadata(row, "type") === "mission"),
    projects: local.filter((row) => getMetadata(row, "type") === "task_project"),
  };
}

export function linkedProjects(directory, mission) {
  return directory.projects.filter((project) => {
    if (!scopedPublic(mission, project.instance_id) || !scopedPublic(project, mission.instance_id))
      return false;
    try {
      resolveMissionProject(project, mission);
      return true;
    } catch {
      return false;
    }
  });
}

export function linkedMission(directory, project) {
  const matches = directory.missions.filter(
    (mission) => linkedProjects({ projects: [project] }, mission).length
  );
  return matches.length === 1 ? matches[0] : null;
}

export async function readProjectTasks(client, instanceId, projectId, directory) {
  requireScope(instanceId);
  const project = directory.projects.find(
    (row) => row.id === projectId && scopedPublic(row, instanceId)
  );
  if (!project) return null;
  const rows = await allRows(() =>
    client
      .from("posts")
      .select(POST_COLUMNS)
      .eq("instance_id", instanceId)
      .eq("group_id", projectId)
      .eq("visibility", "public")
      .eq("metadata->>type", "task")
  );
  return {
    project,
    mission: linkedMission(directory, project),
    tasks: rows.filter(
      (row) =>
        scopedPublic(row, instanceId) &&
        row.group_id === projectId &&
        getMetadata(row, "type") === "task" &&
        getMetadata(row, "group_id") === projectId
    ),
  };
}
