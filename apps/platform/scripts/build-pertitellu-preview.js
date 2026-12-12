#!/usr/bin/env node

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, copyFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const appDirectory = path.resolve(scriptDir, "..");
const viteCli = path.resolve(appDirectory, "node_modules", "vite", "bin", "vite.js");

const PERTITELLU_STATIC_META = {
  title: "Pertitellu — Plateforme Citoyenne de Corte",
  description:
    "Plateforme civique et démocratique de Corte — Consultations, Wiki collaboratif, Kudocracy et transparence.",
  canonicalUrl: "https://pertitellu.baronsmariani.org/",
};

export async function specializePertitelluIndexHtml(
  indexPath = path.join(appDirectory, "dist", "index.html")
) {
  const index = await readFile(indexPath, "utf8");
  let specialized = index
    .replace(
      /<title[^>]*>.*?<\/title>/s,
      `<title id="page-title">${PERTITELLU_STATIC_META.title}</title>`
    )
    .replace(
      /(name="description"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.description}$2`
    )
    .replace(
      /(id="page-description"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.description}$2`
    )
    .replace(/(property="og:title"[^>]*content=")[^"]*(")/s, `$1${PERTITELLU_STATIC_META.title}$2`)
    .replace(/(id="og-title"[^>]*content=")[^"]*(")/s, `$1${PERTITELLU_STATIC_META.title}$2`)
    .replace(
      /(property="og:description"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.description}$2`
    )
    .replace(
      /(id="og-description"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.description}$2`
    )
    .replace(
      /(property="og:url"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.canonicalUrl}$2`
    )
    .replace(/(id="og-url"[^>]*content=")[^"]*(")/s, `$1${PERTITELLU_STATIC_META.canonicalUrl}$2`)
    .replace(
      /(property="og:image"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.canonicalUrl}images/og-image.png$2`
    )
    .replace(
      /(id="og-image"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.canonicalUrl}images/og-image.png$2`
    )
    .replace(
      /(name="twitter:image"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.canonicalUrl}images/og-image.png$2`
    )
    .replace(
      /(id="twitter-image"[^>]*content=")[^"]*(")/s,
      `$1${PERTITELLU_STATIC_META.canonicalUrl}images/og-image.png$2`
    )
    .replaceAll("{{ APP_URL }}", PERTITELLU_STATIC_META.canonicalUrl.replace(/\/$/, ""))
    .replaceAll("Consultation Citoyenne", PERTITELLU_STATIC_META.title)
    .replaceAll(
      "Plateforme de consultation citoyenne incluant un wiki collaboratif et un système de propositions citoyennes.",
      PERTITELLU_STATIC_META.description
    )
    .replaceAll(
      "Participez à la démocratie locale avec notre plateforme de consultation citoyenne.",
      PERTITELLU_STATIC_META.description
    );

  await writeFile(indexPath, specialized, "utf8");
}

function run(args, env = process.env) {
  const result = spawnSync(process.execPath, args, {
    cwd: appDirectory,
    env,
    stdio: "inherit",
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

// Public projection of existing Git-tracked documents, not the SPA or a database export.
export async function buildPertitelluDocumentary(outDirectory) {
  const repository = path.resolve(appDirectory, "../..");
  const revision = execFileSync("git", ["rev-parse", "HEAD"], {
    cwd: repository,
    encoding: "utf8",
  }).trim();
  const files = execFileSync(
    "git",
    ["ls-tree", "-r", "--name-only", revision, "apps/platform/public/docs/officiel"],
    {
      cwd: repository,
      encoding: "utf8",
    }
  )
    .trim()
    .split("\n")
    .filter((file) =>
      /^apps\/platform\/public\/docs\/officiel\/mairie-corte_(convocation-odj|deliberations|proces-verbal)_\d{4}-\d{2}-\d{2}_downloads-\d+\.pdf$/.test(
        file
      )
    );
  if (!files.length) throw new Error("No recognized historical municipal documents");
  const link = (file) =>
    "https://github.com/JeanHuguesRobert/inseme/blob/" +
    revision +
    "/" +
    file.split("/").map(encodeURIComponent).join("/");
  const types = {
    "convocation-odj": "Convocation / ordre du jour",
    deliberations: "Délibérations",
    "proces-verbal": "Procès-verbal",
  };
  const entries = files
    .map((file) => {
      const [, type, date] = path
        .basename(file)
        .match(/^mairie-corte_(.+)_(\d{4}-\d{2}-\d{2})_downloads-/);
      return { file, date, label: types[type] };
    })
    .sort((a, b) => b.date.localeCompare(a.date) || a.label.localeCompare(b.label));
  const index = [
    "<p>" +
      entries.length +
      " documents PDF. Les liens ouvrent les sources archivées, à une révision Git précise.</p>",
    "<ul>" +
      entries
        .map(
          (entry) =>
            "<li>" +
            entry.date +
            ' — <a href="' +
            link(entry.file) +
            '">' +
            entry.label +
            " (PDF)</a></li>"
        )
        .join("") +
      "</ul>",
    "<h2>Travaux documentaires historiques</h2><ul>",
    ...[
      ["guide-citoyen-actes.md", "Guide citoyen des actes municipaux"],
      ["rapport-corte-total.md", "Rapport historique sur la publicité des actes"],
      ["conseils/METHODOLOGIE_AUDIT_ACTES_CORTE.md", "Méthodologie d’audit des actes"],
      ["conseils/conseil-consolidated.md", "Transcriptions consolidées des conseils municipaux"],
    ].map(
      ([file, label]) =>
        '<li><a href="' + link("apps/platform/public/docs/" + file) + '">' + label + "</a></li>"
    ),
    "</ul><p>Documents de travail historiques : consulter les pièces originales pour vérifier une information. Les anciennes indications de fonctionnalités ne décrivent pas le service actuel.</p>",
  ].join("\n");
  const template = await readFile(path.join(appDirectory, "fracta", "en-preparation.html"), "utf8");
  if (!template.includes("<!-- DOCUMENTARY_INDEX -->")) throw new Error("Missing documentary slot");
  const html = template.replace("<!-- DOCUMENTARY_INDEX -->", index);
  await mkdir(outDirectory, { recursive: false });
  await writeFile(path.join(outDirectory, "en-preparation.html"), html, { flag: "wx" });
  return { revision, documents: entries.length };
}

async function main() {
  if (process.argv[2] === "--documentary-only") {
    if (process.argv.length !== 4) throw new Error("Usage: --documentary-only NEW_DIRECTORY");
    console.log(JSON.stringify(await buildPertitelluDocumentary(path.resolve(process.argv[3]))));
    return;
  }

  console.log("🎛️  Compiling briques for pertitellu-corte profile...");
  run([
    path.resolve(appDirectory, "../../packages/cop-host/scripts/compile-briques.js"),
    "--app",
    "platform",
    "--profile",
    "brique-profiles/pertitellu-corte.json",
  ]);

  console.log("⚡ Building Vite SPA for fracta preview...");
  run([viteCli, "build"], {
    ...process.env,
    INSEME_DEPLOYMENT_PROFILE: "pertitellu-corte",
  });

  await specializePertitelluIndexHtml();
  cpSync(path.join(appDirectory, "dist"), path.join(appDirectory, "dist-fracta-preview"), {
    recursive: true,
    force: true,
  });
  // Public facade: no JS / no direct tenant data API. The SPA bundle is private
  // until multi-instance COP verification is independently complete.
  copyFileSync(
    path.join(appDirectory, "fracta", "en-preparation.html"),
    path.join(appDirectory, "dist-fracta-preview", "en-preparation.html")
  );
  console.log("✅ Pertitellu Corte fracta preview build complete!");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Unable to build Pertitellu preview: ${error.message}`);
    process.exitCode = 1;
  });
}
