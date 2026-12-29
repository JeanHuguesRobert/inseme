/** Browser fixture: real React component + Supabase client, intercepted HTTP.
 * Run with installed Playwright/esbuild modules and a local Chromium executable.
 * No live credentials, requests or accounts. */
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { CIVIC_ORIGINS } from "@inseme/cop-host/src/lib/instanceResolver.js";

const esbuild = await import(process.env.ESBUILD_MODULE || "esbuild");
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || "playwright");
const origins = Object.entries(CIVIC_ORIGINS).map(([host, binding]) => ({
  source: "civic-origin",
  instanceId: binding.instanceId,
  subdomain: binding.slug,
  metadata: { canonical_url: "https://" + host },
  supabaseUrl: "https://fixture.invalid",
  supabaseAnonKey: "fixture-publishable-key",
}));

test("the citizen can explicitly associate, revoke and switch situated profiles in a browser", async () => {
  const bundle = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import CivicTwinLink from "./src/components/user/CivicTwinLink.jsx";
        const origins = ${JSON.stringify(origins)};
        const root = createRoot(document.getElementById("root"));
        const supabase = { auth: { getUser: async token => ({data:{user:{id:token}}}) } };
        window.show = (index, account = "account-a", inactive = false) => root.render(
          React.createElement(CivicTwinLink, {
            key: origins[index].instanceId + ":" + account,
            instance: origins[index], supabase,
            session: { access_token: account, user: { id: account } }, inactive
          })
        );
        window.show(0);
      `,
      resolveDir: fileURLToPath(new URL("..", import.meta.url)),
      sourcefile: "civic-twin-link.fixture.jsx",
    },
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    jsx: "automatic",
    define: { "process.env.NODE_ENV": '"production"' },
  });
  const browser = await chromium.launch({
    executablePath: process.env.CHROMIUM || "/usr/bin/chromium",
    args: ["--no-sandbox", "--disable-dev-shm-usage"],
  });
  const a = "a0000000-0000-0000-0000-000000000001";
  const twin = {
    personal_instance_id: a,
    canonical_slug: "fixture-jhn",
    canonical_url: "https://personal.example.invalid",
    twin_root_ref: "twin:fixture-jhn",
  };
  const links = new Map();
  const calls = [];
  let unavailable = false;
  try {
    const page = await browser.newPage();
    await page.route("**/*", async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      if (url.origin !== "https://fixture.invalid") return route.abort();
      if (url.pathname === "/") {
        return route.fulfill({
          contentType: "text/html",
          body: '<div id="root"></div><script type="module" src="/bundle.js"></script>',
        });
      }
      if (url.pathname === "/bundle.js") {
        return route.fulfill({
          contentType: "application/javascript",
          body: bundle.outputFiles[0].text,
        });
      }
      if (url.pathname !== "/rest/v1/rpc/civic_personal_twin_link") return route.abort();
      const account = request.headers().authorization?.replace(/^Bearer /, "");
      const {
        p_instance_id: instance,
        p_action: action,
        p_personal_instance_id: target,
      } = request.postDataJSON();
      assert.ok(origins.some((o) => o.instanceId === instance));
      const key = account + ":" + instance;
      calls.push({ account, instance, action, target });
      let data;
      if (unavailable) return route.fulfill({ status: 503, json: { message: "unavailable" } });
      if (action === "get") data = links.get(key) || { status: "unlinked" };
      else if (action === "candidates")
        data = { status: "candidates", instances: account === "account-a" ? [twin] : [] };
      else if (action === "associate" && account === "account-a" && target === a) {
        data = {
          ...twin,
          status: "verified",
          verification_method: "same_confirmed_auth_account",
          link_id: "b0000000-0000-0000-0000-000000000001",
        };
        links.set(key, data);
      } else if (action === "revoke") {
        links.delete(key);
        data = { status: "unlinked" };
      } else data = { status: "verification_required" };
      return route.fulfill({ json: data });
    });
    await page.goto("https://fixture.invalid/");
    await page.getByRole("button", { name: "Associer fixture-jhn" }).waitFor();
    assert.equal(calls.filter((c) => c.action === "associate").length, 0);
    await page.getByRole("button", { name: "Associer fixture-jhn" }).click();
    await page.getByText("Association vérifiée.", { exact: true }).waitFor();
    assert.equal(links.size, 1);
    await page.evaluate(() => window.show(1));
    await page.getByRole("button", { name: "Associer fixture-jhn" }).waitFor();
    await page.getByRole("button", { name: "Associer fixture-jhn" }).click();
    await page.getByText("Association vérifiée.", { exact: true }).waitFor();
    assert.equal(links.size, 2);
    await page.evaluate(() => window.show(0));
    await page.getByRole("button", { name: "Retirer cette association" }).click();
    await page.getByText("Aucun Jumeau Numérique associé.", { exact: true }).waitFor();
    assert.equal(links.size, 1);
    await page.evaluate(() => window.show(1, "account-b"));
    await page
      .getByText("Aucun Jumeau Numérique personnel vérifié n’a été trouvé pour votre compte.")
      .waitFor();
    assert.equal(await page.getByRole("button", { name: "Associer fixture-jhn" }).count(), 0);
    await page.evaluate(() => window.show(1));
    await page.getByText("Association vérifiée.", { exact: true }).waitFor();
    unavailable = true;
    await page.evaluate(() => window.show(0));
    await page.getByRole("alert").waitFor();
    assert.equal(await page.getByRole("button", { name: "Associer fixture-jhn" }).count(), 0);
    unavailable = false;
    await page.getByRole("button", { name: "Actualiser" }).click();
    await page.getByRole("button", { name: "Associer fixture-jhn" }).waitFor();
    assert.equal(calls.filter((c) => c.action === "associate").length, 2);
    assert.equal(calls.filter((c) => c.action === "revoke").length, 1);
  } finally {
    await browser.close();
  }
});
