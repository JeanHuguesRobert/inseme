import { mkdir, writeFile, rename } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const SOURCE = "https://raw.githubusercontent.com/JeanHuguesRobert/JeanHuguesRobert/main/PRESS.md";
const LINK_BASE = "https://github.com/JeanHuguesRobert/JeanHuguesRobert/blob/main/";

export function projectPressMarkdown(raw) {
  if (typeof raw !== "string" || !/^---\r?\n[\s\S]+?\r?\n---\r?\n/.test(raw)) {
    throw new Error("Invalid press source frontmatter");
  }
  const body = raw.replace(/^---\r?\n[\s\S]+?\r?\n---\r?\n/, "").trimStart();
  if (!body.startsWith("# ") || !body.includes("Dossier de presse")) throw new Error("Invalid press source body");
  // Relative source-document links must resolve at GitHub, not at the Twin.
  return body.replace(/\]\(([^)\s]+)\)/g, (match, href) => {
    if (/^(?:#|[a-z][a-z0-9+.-]*:|\/\/)/i.test(href)) return match;
    return "](" + new URL(href, LINK_BASE).href + ")";
  });
}

export async function fetchPressProjection({ fetcher = fetch } = {}) {
  const response = await fetcher(SOURCE, { signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error("Press source HTTP " + response.status);
  return projectPressMarkdown(await response.text());
}

export async function writePressProjection(dist, content) {
  const target = resolve(dist, "docs/jhn-press.md");
  await mkdir(dirname(target), { recursive: true });
  const temp = target + ".tmp-" + process.pid;
  await writeFile(temp, content, "utf8");
  await rename(temp, target);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), "../dist-jhn");
  await writePressProjection(dist, await fetchPressProjection());
  console.log("JHN press projection refreshed");
}
