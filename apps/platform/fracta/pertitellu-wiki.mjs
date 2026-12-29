// #32: first public, Git-versioned reading slice. No Survey database import.
// These are the already published documentary works, not writable Wiki pages.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import { renderMarkdownStatic } from "../../../packages/ui/src/components/renderMarkdownStatic.js";

const git = promisify(execFile);
const repository = fileURLToPath(new URL("../../..", import.meta.url));
const root = "apps/platform/public/docs/";
const pages = [
  {
    slug: "methodologie-audit",
    title: "Méthodologie d’audit citoyen",
    file: "conseils/METHODOLOGIE_AUDIT_ACTES_CORTE.md",
  },
  {
    slug: "rapport-publicite-actes",
    title: "Rapport historique sur la publicité des actes",
    file: "rapport-corte-total.md",
  },
  {
    slug: "guide-citoyen",
    title: "Guide citoyen historique des actes municipaux",
    file: "guide-citoyen-actes.md",
  },
];
const escape = (value) =>
  String(value).replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
const source = (revision, file) =>
  "https://github.com/JeanHuguesRobert/inseme/blob/" +
  revision +
  "/" +
  (root + file).split("/").map(encodeURIComponent).join("/");
async function readGit(args) {
  const { stdout } = await git("git", args, {
    cwd: repository,
    encoding: "utf8",
    timeout: 5000,
    maxBuffer: 2 * 1024 * 1024,
  });
  return stdout;
}
function html(title, body, status = 200) {
  return new Response(
    '<!doctype html><html lang="fr"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' +
      escape(title) +
      ' — U Pertitellu</title><style>body{font:1rem/1.6 system-ui,sans-serif;max-width:65rem;margin:auto;padding:1.5rem;color:#222}a{color:#174a79}main{overflow-wrap:anywhere}table{border-collapse:collapse;display:block;overflow:auto}td,th{border:1px solid #bbb;padding:.4rem}pre{overflow:auto}input{font:inherit;max-width:95%}nav{margin-bottom:1.5rem}</style><nav><a href="/">U Pertitellu</a> · <a href="/wiki">Wiki</a></nav><main>' +
      body +
      "</main></html>",
    {
      status,
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy":
          "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      },
    }
  );
}
export async function handlePublicCorteWiki(url) {
  const index = url.pathname === "/wiki" || url.pathname === "/wiki/";
  const selected = pages.find((page) => url.pathname === "/wiki/" + page.slug);
  if (!index && !selected) return html("Page introuvable", "<h1>Page Wiki introuvable</h1>", 404);
  try {
    const revision = (await readGit(["rev-parse", "HEAD"])).trim();
    if (!/^[a-f0-9]{40}$/.test(revision)) throw new Error("invalid_revision");
    if (selected) {
      const markdown = await readGit(["show", revision + ":" + root + selected.file]);
      const link = source(revision, selected.file);
      const content = markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, "");
      return html(
        selected.title,
        '<p>Archive historique · lecture seule · les fonctions anciennes décrites ne sont pas nécessairement disponibles.</p><p><a href="' +
          link +
          '">Source Git à cette révision</a> · <code>' +
          revision.slice(0, 12) +
          "</code></p><article>" +
          renderMarkdownStatic(content, link) +
          "</article>"
      );
    }
    const query = (url.searchParams.get("q") || "").trim().slice(0, 200);
    const normalized = (s) =>
      s
        .normalize("NFD")
        .replace(/\p{Diacritic}/gu, "")
        .toLowerCase();
    const matches = [];
    for (const page of pages) {
      // Verify every advertised document exists at this exact revision.
      const content = await readGit(["show", revision + ":" + root + page.file]);
      if (!query || normalized(page.title + "\n" + content).includes(normalized(query)))
        matches.push(page);
    }
    return html(
      "Wiki de Corte",
      '<h1>Wiki de Corte</h1><p>Première ouverture en lecture : travaux historiques sur les actes municipaux. Les contributions ne sont pas encore ouvertes.</p><form action="/wiki" method="get"><label for="q">Rechercher dans les documents</label> <input id="q" name="q" value="' +
        escape(query) +
        '"> <button>Rechercher</button></form><p>' +
        matches.length +
        " document(s)</p><ul>" +
        matches
          .map(
            (page) => '<li><a href="/wiki/' + page.slug + '">' + escape(page.title) + "</a></li>"
          )
          .join("") +
        "</ul><p>Sources à la révision Git <code>" +
        revision.slice(0, 12) +
        "</code>.</p>"
    );
  } catch {
    return html("Wiki indisponible", "<h1>Wiki temporairement indisponible</h1>", 503);
  }
}
