import test from "node:test";
import assert from "node:assert/strict";
import { handleCivicPlatformRequest } from "../fracta/civic-platform-server.mjs";
import { renderMarkdownStatic } from "../../../packages/ui/src/components/renderMarkdownStatic.js";

const corte = "https://pertitellu.baronsmariani.org";
const national = "https://lepp.baronsmariani.org";
const db = { supabaseUrl: "https://example.invalid", supabaseAnonKey: "sb_publishable_fixture" };
const request = (url, method = "GET") =>
  handleCivicPlatformRequest(new Request(url, { method }), db, () => {
    throw new Error("Unexpected database request");
  });
test("Corte reads real committed public documents, search and pinned source; no database required", async () => {
  const index = await request(corte + "/wiki");
  assert.equal(index.status, 200);
  const html = await index.text();
  assert.match(html, /3 document\(s\)/);
  assert.match(html, /\/wiki\/methodologie-audit/);
  const page = await request(corte + "/wiki/methodologie-audit");
  assert.equal(page.status, 200);
  const body = await page.text();
  assert.match(body, /<h1>Méthodologie d’audit citoyen des actes municipaux de Corte<\/h1>/);
  assert.match(
    body,
    /github\.com\/JeanHuguesRobert\/inseme\/blob\/[a-f0-9]{40}\/apps\/platform\/public\/docs\/conseils\//
  );
  assert.doesNotMatch(body, /origin_repository/);
  const results = await request(corte + "/wiki?q=m%C3%A9thodologie");
  assert.match(await results.text(), /\/wiki\/methodologie-audit/);
  assert.match(await (await request(corte + "/wiki?q=zzzzzzzzzz")).text(), /0 document\(s\)/);
});
test("no Corte archive on national host; no arbitrary path or write", async () => {
  for (const url of [
    national + "/wiki",
    national + "/wiki/methodologie-audit",
    corte + "/wiki/unknown",
    corte + "/wiki/%2e%2e/README.md",
  ]) {
    assert.equal((await request(url)).status, 404);
  }
  assert.equal((await request(corte + "/wiki/methodologie-audit", "POST")).status, 405);
  const escaped = await (await request(corte + "/wiki?q=%22%3E%3Cscript%3E")).text();
  assert.doesNotMatch(escaped, /<script>/);
  assert.doesNotMatch(
    renderMarkdownStatic(
      "<script>alert(1)</script>\n\n![remote](https://example.com/a.png)\n\n[bad](javascript:alert(1))",
      corte
    ),
    /<script|<img|href="javascript:/i
  );
});
