/** Read-only structural inventory of two committed trees; never a functional certification. */
import { execFileSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const git = (repo, ...args) =>
  execFileSync("git", ["-C", repo, ...args], { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 });
const tree = (repo, ref) => {
  const sha = git(repo, "rev-parse", "--verify", ref + "^{commit}").trim();
  return {
    sha,
    paths: git(repo, "ls-tree", "-r", "--name-only", sha).trim().split("\n"),
    read: (path) => git(repo, "show", sha + ":" + path),
  };
};

export function literalRoutes(source, kind) {
  const pattern =
    kind === "jsx"
      ? /<Route\s+path\s*=\s*["']([^"']+)["']/g
      : /\bpath\s*:\s*["']([^"']+)["']\s*,\s*component\s*:/g;
  return [...new Set([...source.matchAll(pattern)].map((m) => m[1]))].sort();
}

export function matchByName(legacy, candidates, read) {
  const index = new Map();
  for (const path of candidates) {
    const key = basename(path);
    if (!index.has(key)) index.set(key, []);
    index.get(key).push(path);
  }
  return legacy.map((source) => ({
    source,
    candidates: (index.get(basename(source)) || []).map((path) => ({
      path,
      ...(read ? { blank: !read(path).trim() } : {}),
    })),
  }));
}

export function inventory(surveyRepo, insemeRepo, surveyRef = "HEAD", insemeRef = "HEAD") {
  const s = tree(surveyRepo, surveyRef);
  const i = tree(insemeRepo, insemeRef);
  const page = /\.(jsx|tsx)$/;
  const legacyPages = s.paths.filter((p) => p.startsWith("src/pages/") && page.test(p));
  const targetPages = i.paths.filter((p) => page.test(p));
  const legacyEndpoints = s.paths.filter((p) =>
    /^(src\/)?netlify\/(edge-functions|functions)\/[^/]+\.[jt]s$/.test(p)
  );
  const targetEndpoints = i.paths.filter((p) =>
    /\/(netlify\/(edge-functions|functions)|edge|functions)\/[^/]+\.[jt]s$/.test(p)
  );
  const app = "apps/platform/src/App.jsx";
  const configPaths = i.paths.filter((p) => /^packages\/[^/]+\/brique\.config\.js$/.test(p));
  const targetRoutes = new Map();
  for (const path of [app, ...configPaths]) {
    for (const route of literalRoutes(i.read(path), path === app ? "jsx" : "config")) {
      if (!targetRoutes.has(route)) targetRoutes.set(route, []);
      targetRoutes.get(route).push(path);
    }
  }
  const pages = matchByName(legacyPages, targetPages);
  const endpoints = matchByName(legacyEndpoints, targetEndpoints, i.read);
  const routes = literalRoutes(s.read("src/App.jsx"), "jsx").map((source) => ({
    source,
    candidates: targetRoutes.get(source) || [],
  }));
  const counts = (rows) => ({
    total: rows.length,
    withCandidate: rows.filter((r) => r.candidates.length).length,
  });
  return {
    schema: "survey-inseme-structural-inventory/v1",
    source: { survey: s.sha, inseme: i.sha },
    target: "https://lepp.baronsmariani.org",
    qualification:
      "static-candidates-only; no route activation, schema, behavior or deployment proof",
    summary: { pages: counts(pages), routes: counts(routes), endpoints: counts(endpoints) },
    pages,
    routes,
    endpoints,
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [surveyRepo, insemeRepo, surveyRef, insemeRef] = process.argv.slice(2);
  if (!surveyRepo || !insemeRepo) {
    console.error(
      "Usage: node survey-parity.mjs SURVEY_REPO INSEME_REPO [SURVEY_REF] [INSEME_REF]"
    );
    process.exitCode = 2;
  } else {
    console.log(JSON.stringify(inventory(surveyRepo, insemeRepo, surveyRef, insemeRef), null, 2));
  }
}
