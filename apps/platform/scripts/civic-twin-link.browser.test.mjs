/** Browser fixture: real situated profile page, React + Supabase client, intercepted HTTP.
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
  metadata: {
    canonical_url: "https://" + host,
    instance_id: binding.instanceId,
    deployment_kind: "civic",
    application_profile: "civic-platform",
  },
  supabaseUrl: "https://fixture.invalid",
  supabaseAnonKey: "fixture-publishable-key",
}));

test("the citizen can explicitly associate, revoke and switch situated profiles in a browser", async () => {
  const bundle = await esbuild.build({
    stdin: {
      contents: `
        import React from "react";
        import { createRoot } from "react-dom/client";
        import { MemoryRouter, Routes, Route } from "react-router-dom";
        import CivicProfile from "./src/pages/CivicProfile.jsx";
        import CivicUsers from "./src/pages/CivicUsers.jsx";
        const origins = ${JSON.stringify(origins)};
        const root = createRoot(document.getElementById("root"));
        import { createClient } from "@supabase/supabase-js";
        const publicClient = createClient("https://fixture.invalid", "fixture-publishable-key", {accessToken: async () => window.fixtureSession?.session?.access_token || null});
        const supabase = {
          auth:{getUser:async token => ({data:{user:{...window.fixtureSession.session?.user,id:token}}})},
          rpc:(...args)=>publicClient.rpc(...args)
        };
        window.show = (index, account = "account-a", email = account + "@example.invalid", is_anonymous = false) => {
          window.fixtureIndex = index;
          window.fixtureSession = { supabase, loading: false,
            session: account ? { access_token: account, user: { id: account, email, is_anonymous, email_confirmed_at: "2026-12-30T00:00:00Z" } } : null };
          root.render(React.createElement(MemoryRouter, null,
            React.createElement(Routes,null,
              React.createElement(Route,{path:"/",element:React.createElement(CivicProfile,{instance:origins[index]})}),
              React.createElement(Route,{path:"/profile",element:React.createElement(CivicProfile,{instance:origins[index]})}),
              React.createElement(Route,{path:"/users",element:React.createElement(CivicUsers,{instance:origins[index]})}),
              React.createElement(Route,{path:"/users/:id",element:React.createElement(CivicUsers,{instance:origins[index]})})
            )));
        };
        window.fixtureAuth = {
          auth: {
            signInWithPassword: async credentials => {
              window.fixtureCredentials = credentials;
              window.show(window.fixtureIndex, "account-a", credentials.email);
              return { data: { user: { id: "account-a" } } };
            }
          }
        };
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
    define: {
      "process.env.NODE_ENV": '"production"',
      "import.meta.env": JSON.stringify({ APP_VERSION: "fixture", MODE: "test", PROD: true }),
    },
    plugins: [
      {
        name: "fixture-auth-context",
        setup(build) {
          build.onResolve({ filter: /SupabaseContext\.jsx$/ }, () => ({
            path: "fixture-auth-context",
            namespace: "fixture",
          }));
          // Exercise the real AuthModal and shared Login; only replace its
          // Auth service/context/config dependencies, never send a real login.
          const authDependencies = {
            "../../lib/supabase.js": "export const getSupabase = () => window.fixtureAuth;",
            "@inseme/cop-host":
              'export const ANONYMOUS_EMAIL = "anonymous@lepp.com"; export const useCurrentUser = () => ({});',
            "../../common/config/instanceConfig.client.js":
              "export const loadInstanceConfig = async () => {};",
          };
          build.onResolve({ filter: /.*/ }, (args) => {
            if (!args.importer.endsWith("/common/AuthModal.jsx")) return;
            if (Object.hasOwn(authDependencies, args.path)) {
              return { path: args.path, namespace: "fixture-auth-dependency" };
            }
            if (args.path === "@inseme/ui") {
              return { path: "fixture-ui-barrel", namespace: "fixture-ui" };
            }
          });
          build.onLoad({ filter: /.*/, namespace: "fixture-ui" }, () => ({
            contents: 'export { default as AuthModal } from "./components/UiAuthModal.jsx";',
            resolveDir: fileURLToPath(new URL("../../../packages/ui/src", import.meta.url)),
            loader: "js",
          }));
          build.onLoad({ filter: /.*/, namespace: "fixture-auth-dependency" }, (args) => ({
            contents: authDependencies[args.path],
            loader: "js",
          }));
          build.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({
            contents: "export function useSupabase() { return window.fixtureSession; }",
            loader: "js",
          }));
        },
      },
    ],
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
  const publications = new Map();
  const memberships = new Set();
  const twinC = {
    ...twin,
    personal_instance_id: "c0000000-0000-0000-0000-000000000003",
    canonical_slug: "fixture-c",
    twin_root_ref: "twin:fixture-c",
  };
  const calls = [];
  let unavailable = false;
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    page.on("pageerror", (error) => console.error("Browser fixture:", error.message));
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
      const account = request.headers().authorization?.replace(/^Bearer /, "");
      if (url.pathname === "/rest/v1/rpc/civic_set_public_participation") {
        const args = request.postDataJSON();
        const key = account + ":" + args.p_instance_id;
        if (args.p_action === "publish") {
          assert.equal(args.p_terms_version, "platform-public-v1");
          assert.equal(args.p_email, "account-c@example.invalid");
          memberships.add(key);
          publications.set(key, {
            instance_id: args.p_instance_id,
            user_id: a,
            membership_ref: "membership:" + key,
            subject_ref: "subject:declared:" + key,
            declared_name: args.p_declared_name,
            email: args.p_email,
          });
        } else publications.delete(key);
        return route.fulfill({ json: null });
      }
      if (url.pathname === "/rest/v1/rpc/civic_public_users") {
        const { p_instance_id } = request.postDataJSON();
        return route.fulfill({
          json: [...publications.values()].filter((p) => p.instance_id === p_instance_id),
        });
      }
      if (url.pathname === "/rest/v1/rpc/civic_contribution_attribution") {
        const { p_instance_id: instance } = request.postDataJSON();
        return route.fulfill({
          json:
            account === "account-c"
              ? publications.has(account + ":" + instance)
                ? [
                    {
                      ...publications.get(account + ":" + instance),
                      attribution_basis: "authenticated_account_self_declaration",
                    },
                  ]
                : []
              : [
                  {
                    instance_id: instance,
                    membership_ref: "membership:" + instance + ":" + account,
                    subject_ref: "subject:declared:" + instance + ":" + account,
                    declared_name: "Citoyen " + account,
                    attribution_basis: "authenticated_account_self_declaration",
                  },
                ],
        });
      }
      if (url.pathname === "/rest/v1/civic_memberships") {
        const id = url.searchParams.get("instance_id")?.replace(/^eq\./, "");
        const key = account + ":" + id;
        return route.fulfill({
          json: memberships.has(key)
            ? [{ status: "registered_member", public_email: publications.get(key)?.email ?? null }]
            : [],
        });
      }
      if (url.pathname === "/api/civic/portfolio") {
        // This fixture does not test the independent portfolio backend.
        return route.fulfill({ status: 503, json: { error: "fixture_unavailable" } });
      }
      if (url.pathname !== "/rest/v1/rpc/civic_personal_twin_link") return route.abort();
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
      const candidate = account === "account-a" ? twin : account === "account-c" ? twinC : null;
      if (account === "account-c" && !publications.has(key) && action !== "revoke")
        data = { status: "membership_required" };
      else if (action === "get") data = links.get(key) || { status: "unlinked" };
      else if (action === "candidates")
        data = { status: "candidates", instances: candidate ? [candidate] : [] };
      else if (action === "associate" && candidate && target === candidate.personal_instance_id) {
        data = {
          ...candidate,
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
    await page.getByRole("heading", { name: "Votre profil citoyen" }).waitFor();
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
    const before = calls.length;
    await page.evaluate(() => window.show(0, "account-c"));
    await page.getByRole("heading", { name: "Déclarez votre participation" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Votre Jumeau Numérique" }).count(), 0);
    await page.getByLabel("Nom de participation").fill("Camille publique");
    assert.equal(
      await page.getByRole("button", { name: "Participer publiquement" }).isDisabled(),
      true
    );
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Participer publiquement" }).click();
    await page.getByText("Adresse électronique publique : account-c@example.invalid").waitFor();
    await page.getByRole("button", { name: "Associer fixture-c" }).click();
    await page.getByText("Association vérifiée.", { exact: true }).waitFor();
    // Public participation can be withdrawn independently of a private link.
    const localC = "account-c:" + origins[0].instanceId;
    await page.getByRole("button", { name: "Retirer votre participation publique" }).click();
    await page.getByRole("button", { name: "Retirer une éventuelle association" }).waitFor();
    assert.ok(links.has(localC));
    await page.getByRole("button", { name: "Retirer une éventuelle association" }).click();
    await page.getByText("Aucune association active.", { exact: true }).waitFor();
    assert.ok(!links.has(localC));
    await page.getByLabel("Nom de participation").fill("Camille publique");
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Participer publiquement" }).click();
    await page.getByText("Adresse électronique publique : account-c@example.invalid").waitFor();
    // Same account, session and instance; refreshed candidates must be visible.
    await page.getByRole("button", { name: "Associer fixture-c" }).waitFor();
    await page.getByRole("link", { name: "Annuaire public des usagers" }).click();
    await page.getByText("account-c@example.invalid", { exact: true }).waitFor();
    await page.evaluate(() => window.show(0, null));
    await page.getByText("account-c@example.invalid", { exact: true }).waitFor();
    await page.getByRole("link", { name: "Votre participation" }).click();
    await page.evaluate(() => window.show(0, "account-c"));
    await page.getByRole("button", { name: "Retirer votre participation publique" }).click();
    await page.getByRole("heading", { name: "Déclarez votre participation" }).waitFor();
    assert.equal(publications.size, 0);
    await page.evaluate(() => window.show(0, null));
    await page.getByRole("heading", { name: "Déclarez votre participation" }).waitFor({
      state: "detached",
    });
    assert.equal(await page.getByRole("heading", { name: "Votre Jumeau Numérique" }).count(), 0);
    assert.ok(calls.slice(before).every((c) => c.account === "account-c"));
    await page.getByRole("button", { name: "Se connecter avec son compte personnel" }).click();
    await page.getByRole("heading", { name: "Bienvenue" }).waitFor();
    assert.equal(await page.getByText("Continuer en tant qu'invité").count(), 0);
    await page.getByPlaceholder("votre@email.com").fill("fixture@example.invalid");
    await page.locator('input[type="password"]').fill("fixture-not-a-real-password");
    await page.getByRole("button", { name: "Se connecter", exact: true }).click();
    await page.getByRole("button", { name: "Associer fixture-jhn" }).waitFor();
    assert.deepEqual(await page.evaluate(() => window.fixtureCredentials), {
      email: "fixture@example.invalid",
      password: "fixture-not-a-real-password",
    });
    const afterLogin = calls.length;
    await page.evaluate(() => window.show(0, "guest", "anonymous@lepp.com"));
    await page.getByRole("button", { name: "Se connecter avec son compte personnel" }).waitFor();
    assert.equal(await page.getByRole("heading", { name: "Votre Jumeau Numérique" }).count(), 0);
    assert.equal(calls.length, afterLogin);
    await page.evaluate(() => window.show(0, "anonymous", undefined, true));
    await page.getByRole("button", { name: "Se connecter avec son compte personnel" }).waitFor();
    assert.equal(calls.length, afterLogin);
    assert.equal(calls.filter((c) => c.action === "associate").length, 3);
    assert.equal(calls.filter((c) => c.action === "revoke").length, 2);
  } finally {
    await browser.close();
  }
});
