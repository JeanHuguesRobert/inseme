import { test } from "node:test";
import assert from "node:assert/strict";
import { literalRoutes, matchByName } from "./survey-parity.mjs";

test("literal declarations, not menus or dynamic routes", () => {
  assert.deepEqual(
    literalRoutes('<Route\n path="/wiki" /><Route path="/wiki" /><Route path={x} />', "jsx"),
    ["/wiki"]
  );
  assert.deepEqual(
    literalRoutes('path: "/menu", icon: "x", path: "/wiki", component: "./Wiki"', "config"),
    ["/wiki"]
  );
});
test("preserves ambiguous candidates and unmatched sources", () => {
  assert.deepEqual(matchByName(["a/Wiki.jsx", "a/Missing.jsx"], ["b/Wiki.jsx", "c/Wiki.jsx"]), [
    { source: "a/Wiki.jsx", candidates: [{ path: "b/Wiki.jsx" }, { path: "c/Wiki.jsx" }] },
    { source: "a/Missing.jsx", candidates: [] },
  ]);
});
test("blank candidate is not an implemented endpoint", () => {
  assert.deepEqual(
    matchByName(["a/feed.js"], ["b/feed.js"], () => "\n"),
    [{ source: "a/feed.js", candidates: [{ path: "b/feed.js", blank: true }] }]
  );
});

test("historic Wiki creation URL is selected by the civic profile and preserves the slug", async () => {
  const { default: manifest } = await import("../../../packages/brique-wiki/brique.config.js");
  const { loadBriqueProfile, selectBriqueCapabilities } =
    await import("../../../packages/cop-host/src/brique-profile.js");
  const profile = loadBriqueProfile(
    new URL("../brique-profiles/pertitellu-corte.json", import.meta.url).pathname
  );
  const routes = selectBriqueCapabilities(manifest, profile).routes;
  assert.deepEqual(
    routes.find((r) => r.path === "/wiki/new/:slug"),
    {
      path: "/wiki/new/:slug",
      component: "./src/pages/WikiCreate",
      protected: true,
    }
  );
});
