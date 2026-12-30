/** Real React route and Supabase client on intercepted HTTP, no live data. */
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import manifest from "../../../packages/brique-tasks/brique.config.js";
import {
  loadBriqueProfile,
  selectBriqueCapabilities,
} from "../../../packages/cop-host/src/brique-profile.js";

const esbuild = await import(process.env.ESBUILD_MODULE || "esbuild");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const root = fileURLToPath(new URL("../../..", import.meta.url));
const profile = loadBriqueProfile(root + "/apps/platform/brique-profiles/pertitellu-corte.json");
const selected = selectBriqueCapabilities(manifest, profile).routes;
const routeSource = selected
  .map((r, i) => `import Page${i} from "../../packages/brique-tasks/${r.component.slice(2)}.jsx";`)
  .join("\n");
const routeElements = selected
  .map((r, i) => `<Route path="${r.path}/*" element={<Page${i}/>} />`)
  .join("\n");

test("historical links navigate to a scoped mission, project, Kanban and task", async () => {
  assert.equal(selected.length, 15);
  const a = "10000000-0000-4000-8000-000000000001";
  const b = "10000000-0000-4000-8000-000000000002";
  const m = "30000000-0000-4000-8000-000000000001";
  const p = "30000000-0000-4000-8000-000000000002";
  const t = "40000000-0000-4000-8000-000000000001";
  const bundle = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import {createRoot} from "react-dom/client";
        import {BrowserRouter,Routes,Route,Navigate} from "react-router-dom";
        import {initSupabaseWithInstance} from "@inseme/cop-host/client/supabase.js";
        ${routeSource}
        initSupabaseWithInstance({ instanceId: "${a}", subdomain:"fixture",supabaseUrl:"https://fixture.invalid",supabaseAnonKey:"sb_publishable_fixture" });
        createRoot(document.getElementById("root")).render(
          <BrowserRouter><Routes>${routeElements}
            <Route path="/missions/*" element={<Navigate to="/projects" replace />} />
            <Route path="/tasks/*" element={<Navigate to="/projects" replace />} />
          </Routes></BrowserRouter>
        );
      `,
      resolveDir: root + "/apps/platform",
      sourcefile: "civic-tasks.fixture.jsx",
      loader: "jsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    page.setDefaultNavigationTimeout(10000);
    const errors = [];
    const calls = [];
    let unavailable = false;
    const createdGroups = [];
    const createdTasks = [];
    const writes = [];
    // The existing client reads the same persisted Auth session as in the
    // real application. The token is only a fixture, checked by the handler.
    await page.addInitScript(() => {
      const key = "sb-fixture-auth";
      const part = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
      const body = btoa(
        JSON.stringify({
          sub: "20000000-0000-4000-8000-000000000001",
          exp: 4102444800,
          role: "authenticated",
        })
      );
      localStorage.setItem(
        key,
        JSON.stringify({
          access_token: part + "." + body + ".fixture",
          refresh_token: "fixture-refresh",
          expires_at: 4102444800,
          expires_in: 3600,
          token_type: "bearer",
          user: {
            id: "20000000-0000-4000-8000-000000000001",
            email: "fixture@example.invalid",
            aud: "authenticated",
          },
        })
      );
    });
    page.on("pageerror", (e) => errors.push(e.message));
    await page.route("**/*", async (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== "https://fixture.invalid") return route.abort();
      if (url.pathname === "/bundle.js")
        return route.fulfill({
          contentType: "application/javascript",
          body: bundle.outputFiles[0].text,
        });
      if (url.pathname.startsWith("/rest/v1/")) {
        const table = url.pathname.split("/").pop();
        if (table === "civic_tasks_create") {
          const body = route.request().postDataJSON();
          if (
            body.p_instance_id !== a ||
            !/^Bearer .*\.fixture$/.test(route.request().headers().authorization || "")
          )
            return route.fulfill({ status: 403, json: { message: "fixture_invalid_actor" } });
          writes.push(body);
          const { p_id: id, p_kind: kind, p_parent_id: parent, p_data: data } = body;
          if (kind === "task")
            createdTasks.push({
              id,
              group_id: parent,
              instance_id: a,
              visibility: "public",
              content: "# " + data.title + "\n\n" + data.description,
              metadata: { type: "task", group_id: parent, task_details: { status: data.status } },
            });
          else
            createdGroups.push({
              id,
              instance_id: a,
              name: data.title,
              description: data.description,
              visibility: "public",
              metadata: { type: kind, linked_mission_id: parent },
            });
          return route.fulfill({ json: { id, instance_id: a, kind, status: "created" } });
        }
        calls.push({
          table,
          instance: url.searchParams.get("instance_id"),
          group: url.searchParams.get("group_id"),
        });
        if (unavailable)
          return route.fulfill({
            status: 404,
            json: { code: "PGRST205", message: "table not available" },
          });
        if (table === "groups")
          return route.fulfill({
            json: [
              {
                id: m,
                instance_id: a,
                name: "Mission fictive",
                description: "Description mission",
                visibility: "public",
                metadata: { type: "mission" },
              },
              {
                id: p,
                instance_id: a,
                name: "Projet fictif",
                visibility: "public",
                metadata: {
                  type: "task_project",
                  linked_mission_id: m,
                  project_details: { workflow_states: ["todo", "done"] },
                },
              },
              {
                id: "foreign",
                instance_id: b,
                name: "Projet étranger",
                visibility: "public",
                metadata: { type: "task_project" },
              },
              ...createdGroups,
            ],
          });
        if (table === "posts")
          return route.fulfill({
            json: [
              {
                id: t,
                group_id: p,
                instance_id: a,
                visibility: "public",
                content: "# Tâche fictive\n\nDétail fictif",
                metadata: { type: "task", group_id: p, task_details: { status: "review" } },
              },
              ...createdTasks,
            ],
          });
        return route.abort();
      }
      return route.fulfill({
        contentType: "text/html",
        body: '<div id="root"></div><script type="module" src="/bundle.js"></script>',
      });
    });
    await page.goto("https://fixture.invalid/projects");
    await page
      .getByText("Mission fictive", { exact: true })
      .waitFor()
      .catch(async (e) => {
        console.error("fixture diagnostic", await page.locator("body").innerText(), errors, calls);
        throw e;
      });
    assert.equal(await page.getByText("Projet étranger").count(), 0);
    await page.locator("a[href='/projects/mission/" + m + "']").click();
    await page.getByRole("heading", { name: "Mission fictive" }).waitFor();
    await page.getByRole("link", { name: /Projet fictif/ }).click();
    await page.getByRole("heading", { name: "Projet fictif" }).waitFor();
    await page.getByText("Tâche fictive", { exact: true }).waitFor();
    await page.getByRole("link", { name: /Tâche fictive/ }).click();
    await page.getByRole("heading", { name: "Tâche fictive" }).waitFor();
    await page.getByText("Détail fictif", { exact: true }).waitFor();
    assert.ok(calls.every((c) => c.instance === "eq." + a));
    assert.ok(calls.filter((c) => c.table === "posts").every((c) => c.group === "eq." + p));
    await page.goto("https://fixture.invalid/tasks/" + p + "/task/" + t);
    await page.getByRole("heading", { name: "Tâche fictive" }).waitFor();
    await page.goto("https://fixture.invalid/missions/" + m);
    await page.getByRole("heading", { name: "Mission fictive" }).waitFor();
    await page.goto("https://fixture.invalid/tasks");
    await page.getByRole("heading", { name: "Projets & Actions" }).waitFor();
    assert.ok(page.url().endsWith("/tasks"));
    console.log("read routes passed");
    await page.getByRole("link", { name: "Créer une mission" }).click();
    await page.getByLabel("Titre de la mission").fill("Nouvelle mission");
    await page.getByRole("button", { name: "Publier la mission" }).click();
    await page
      .getByRole("heading", { name: "Nouvelle mission" })
      .waitFor()
      .catch(async (e) => {
        console.error(
          "creation diagnostic",
          await page.locator("body").innerText(),
          errors,
          writes
        );
        throw e;
      });
    console.log("mission passed");
    assert.equal(writes[0].p_kind, "mission");
    await page.goto("https://fixture.invalid/tasks/new");
    await page.getByLabel("Nom du projet").fill("Nouveau projet");
    await page.getByLabel("Mission associée").selectOption(writes[0].p_id);
    await page.getByRole("button", { name: "Publier le projet" }).click();
    await page.getByRole("heading", { name: "Nouveau projet" }).waitFor();
    console.log("project passed");
    assert.equal(writes[1].p_parent_id, writes[0].p_id);
    await page.getByRole("link", { name: "Créer une tâche" }).click();
    await page.getByLabel("Titre de la tâche").fill("Nouvelle tâche");
    await page.getByLabel("Description", { exact: true }).fill("Texte");
    await page.getByRole("button", { name: "Publier la tâche" }).click();
    await page.getByRole("heading", { name: "Nouvelle tâche" }).waitFor();
    assert.equal(writes[2].p_parent_id, writes[1].p_id);
    assert.deepEqual(
      writes.map((w) => w.p_kind),
      ["mission", "task_project", "task"]
    );
    unavailable = true;
    await page.goto("https://fixture.invalid/projects");
    await page
      .getByRole("alert")
      .waitFor({ timeout: 15000 })
      .catch(async (e) => {
        console.error(
          "unavailable diagnostic",
          await page.locator("body").innerText(),
          errors,
          calls.slice(-8)
        );
        throw e;
      });
    assert.equal(await page.getByText("Aucun projet public.").count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
  }
});
