import test from "node:test";
import assert from "node:assert/strict";
import {
  readTaskDirectory,
  readProjectTasks,
  linkedProjects,
  linkedMission,
} from "../src/lib/taskDirectory.js";

const group = (id, type, instance_id = "corte", extra = {}, visibility = "public") => ({
  id,
  instance_id,
  visibility,
  metadata: { type, ...extra },
});
const task = (id, project, instance_id = "corte", extra = {}, visibility = "public") => ({
  id,
  group_id: project,
  instance_id,
  visibility,
  metadata: { type: "task", group_id: project, ...extra },
});
const groups = [
  group("m", "mission", "corte", { linked_task_project_ids: ["p2", "foreign", "bad"] }),
  group("p", "task_project", "corte", { linked_mission_id: "m" }),
  group("p2", "task_project"),
  group("bad", "task_project", "corte", { linked_mission_id: "other" }),
  group("foreign", "task_project", "national", { linked_mission_id: "m" }),
  group("private", "task_project", "corte", {}, "private"),
  group("deleted", "task_project", "corte", { isDeleted: true }),
  group("ordinary", "group"),
];
const posts = [
  task("t", "p"),
  task("wrong-instance", "p", "national"),
  task("wrong-group", "p2"),
  task("private-task", "p", "corte", {}, "private"),
  task("wrong-link", "p", "corte", { group_id: "p2" }),
  task("deleted-task", "p", "corte", { isDeleted: true }),
  task("ordinary-post", "p", "corte", { type: "discussion" }),
];

function fixture({ error = null, dataOverride = null } = {}) {
  const calls = [];
  return {
    calls,
    client: {
      from(table) {
        const call = { table, filters: [] };
        calls.push(call);
        const q = {
          select(columns) {
            call.columns = columns;
            return q;
          },
          eq(key, value) {
            call.filters.push([key, value]);
            return q;
          },
          in(key, value) {
            call.filters.push([key, value]);
            return q;
          },
          order(key) {
            call.order = key;
            return q;
          },
          async range(start, end) {
            call.range = [start, end];
            // Deliberately ignore filters to verify the local validation too.
            return {
              data: (dataOverride || (table === "groups" ? groups : posts)).slice(start, end + 1),
              error,
            };
          },
        };
        return q;
      },
    },
  };
}

test("scope, types, legacy associations, no private/deleted/foreign rows", async () => {
  const { client, calls } = fixture();
  const directory = await readTaskDirectory(client, "corte");
  assert.deepEqual(
    directory.missions.map((row) => row.id),
    ["m"]
  );
  assert.deepEqual(
    directory.projects.map((row) => row.id),
    ["p", "p2", "bad"]
  );
  assert.deepEqual(
    linkedProjects(directory, directory.missions[0]).map((row) => row.id),
    ["p", "p2"]
  );
  assert.equal(linkedMission(directory, directory.projects[2]), null);
  const project = await readProjectTasks(client, "corte", "p", directory);
  assert.deepEqual(
    project.tasks.map((row) => row.id),
    ["t"]
  );
  assert.equal(project.mission.id, "m");
  assert.equal(await readProjectTasks(client, "corte", "foreign", directory), null);
  assert.equal(await readProjectTasks(client, "national", "p", directory), null);
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[0].filters[0], ["instance_id", "corte"]);
  assert.deepEqual(calls[1].filters.slice(0, 2), [
    ["instance_id", "corte"],
    ["group_id", "p"],
  ]);
  assert.ok(
    calls.every(
      (call) => !call.columns.includes("author_id") && !call.columns.includes("created_by")
    )
  );
});

test("unknown scope and unavailable backend do not masquerade as an empty directory", async () => {
  const { client, calls } = fixture({ error: { message: "missing table" } });
  await assert.rejects(readTaskDirectory(client, null), /Instance non résolue/);
  assert.equal(calls.length, 0);
  await assert.rejects(readTaskDirectory(client, "corte"), /indisponibles/);
});

test("directory pages through the complete public result", async () => {
  const data = Array.from({ length: 205 }, (_, i) => group("p" + i, "task_project"));
  const { client, calls } = fixture({ dataOverride: data });
  assert.equal((await readTaskDirectory(client, "corte")).projects.length, 205);
  assert.deepEqual(
    calls.map((call) => call.range),
    [
      [0, 199],
      [200, 399],
    ]
  );
});
