import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
const esbuild = await import(process.env.ESBUILD_MODULE || "esbuild");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const app = fileURLToPath(new URL("..", import.meta.url));
const a = "10000000-0000-4000-8000-000000000001";
const b = "10000000-0000-4000-8000-000000000002";
const g = "20000000-0000-4000-8000-000000000001";
const p = "20000000-0000-4000-8000-000000000002";
const c = "20000000-0000-4000-8000-000000000003";
const r = "20000000-0000-4000-8000-000000000004";
const date = "2025-12-01T10:00:00Z";
const rows = {
  groups: [
    {
      id: g,
      instance_id: a,
      name: "Groupe historique",
      description: "Description",
      visibility: "public",
      metadata: {},
      created_at: date,
    },
  ],
  posts: [
    {
      id: p,
      instance_id: a,
      group_id: g,
      content: "**Texte historique**",
      visibility: "public",
      metadata: { title: "Article historique", gazette: "global" },
      created_at: date,
    },
  ],
  comments: [
    {
      id: c,
      instance_id: a,
      post_id: p,
      content: "Commentaire historique",
      metadata: {},
      created_at: date,
    },
  ],
  reactions: [
    { id: r, instance_id: a, target_type: "comment", target_id: c, emoji: "👍", created_at: date },
  ],
};

test("real social component: visitor group, post, Gazette, comment and isolated instance", async () => {
  const bundle = await esbuild.build({
    stdin: {
      contents: `
      import React from "react";
      import {createRoot} from "react-dom/client";
      import {BrowserRouter,Routes,Route} from "react-router-dom";
      import {createClient} from "@supabase/supabase-js";
      import CivicSocial from "./src/pages/CivicSocial.jsx";
      const scope=location.hostname==="corte.fixture.invalid"?"${a}":"${b}";
      const instance={source:"civic-origin",instanceId:scope,subdomain:location.hostname.split(".")[0],displayName:location.hostname,
        metadata:{instance_id:scope,deployment_kind:"civic",application_profile:"civic-platform",canonical_url:"https://"+location.hostname}};
      window.fixtureClient=createClient("https://db.fixture.invalid","fixture-key",{accessToken:async()=>null});
      createRoot(document.getElementById("root")).render(<BrowserRouter><Routes>
        <Route path="/social" element={<CivicSocial instance={instance}/>}/>
        <Route path="/groups" element={<CivicSocial instance={instance} mode="groups"/>}/>
        <Route path="/groups/:id" element={<CivicSocial instance={instance} mode="group"/>}/>
        <Route path="/posts/:id" element={<CivicSocial instance={instance} mode="post"/>}/>
        <Route path="/gazette" element={<CivicSocial instance={instance} mode="gazette"/>}/>
      </Routes></BrowserRouter>);
    `,
      resolveDir: app,
      sourcefile: "social.fixture.jsx",
      loader: "jsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"', "import.meta.env": "{}" },
    plugins: [
      {
        name: "fixture-context",
        setup(build) {
          build.onResolve({ filter: /SupabaseContext\.jsx$/ }, () => ({
            path: "context",
            namespace: "fixture",
          }));
          build.onResolve({ filter: /\/cop-host\/src\/index\.js$/ }, (args) =>
            args.importer.endsWith("MarkdownViewer.jsx")
              ? { path: "config", namespace: "fixture" }
              : null
          );
          build.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
            contents:
              args.path === "context"
                ? "export const useSupabase=()=>({supabase:window.fixtureClient});"
                : "export const substituteVariables=x=>x,getCommonVariables=()=>({}),getConfig=()=>({});",
          }));
        },
      },
    ],
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const scopes = [];
  try {
    for (const [host, scope] of [
      ["corte.fixture.invalid", a],
      ["national.fixture.invalid", b],
    ]) {
      const page = await browser.newPage();
      const errors = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.setDefaultTimeout(10000);
      await page.route("**/*", async (route) => {
        const url = new URL(route.request().url());
        if (url.hostname === "db.fixture.invalid") {
          const table = url.pathname.split("/").at(-1);
          if (!Object.hasOwn(rows, table)) return route.fulfill({ status: 404 });
          assert.equal(url.searchParams.get("instance_id"), "eq." + scope);
          scopes.push(scope);
          const data = rows[table].filter((row) => {
            for (const [key, value] of url.searchParams) {
              if (key === "select" || key === "order" || key === "offset" || key === "limit")
                continue;
              const actual = key === "metadata->>gazette" ? row.metadata?.gazette : row[key];
              if (value.startsWith("eq.") && actual !== value.slice(3)) return false;
              if (value.startsWith("in.(") && !value.slice(4, -1).split(",").includes(actual))
                return false;
            }
            return true;
          });
          return route.fulfill({ json: data, headers: { "access-control-allow-origin": "*" } });
        }
        if (url.hostname !== host) return route.abort();
        if (url.pathname === "/bundle.js")
          return route.fulfill({
            contentType: "application/javascript",
            body: bundle.outputFiles[0].text,
          });
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div><script type="module" src="/bundle.js"></script>',
        });
      });
      await page.goto("https://" + host + "/social");
      if (scope === a) {
        await page.getByRole("link", { name: "Groupe historique" }).click();
        await page.getByRole("heading", { name: "Groupe historique" }).waitFor();
        await page.getByRole("link", { name: "Article historique" }).click();
        await page.getByText("Texte historique", { exact: true }).waitFor();
        await page.getByText("Commentaire historique", { exact: true }).waitFor();
        await page.getByText("👍", { exact: true }).waitFor();
        await page.getByRole("link", { name: "Gazette", exact: true }).click();
        await page.getByRole("link", { name: "Article historique" }).waitFor();
      } else {
        await page.getByText("Aucune publication.", { exact: true }).waitFor();
        assert.equal(await page.getByText("Article historique", { exact: true }).count(), 0);
        await page.goto("https://" + host + "/posts/" + p);
        await page.getByText("Publication indisponible dans cette instance.").waitFor();
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
    assert(scopes.includes(a) && scopes.includes(b));
  } finally {
    await browser.close();
  }
});
