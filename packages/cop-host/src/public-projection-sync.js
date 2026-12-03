import { lstatSync, readdirSync, readFileSync, mkdirSync, copyFileSync } from "node:fs";
import { join } from "node:path";

function statIfPresent(path) {
  try {
    return lstatSync(path);
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

// Refresh physical projections without following destination symlinks or deleting extras.
export function syncPublicProjection(source, destination) {
  const target = statIfPresent(destination);
  if (target?.isSymbolicLink()) return 0;
  if (target && !target.isDirectory())
    throw new Error(`Not a projection directory: ${destination}`);
  mkdirSync(destination, { recursive: true });
  let changed = 0;
  for (const entry of readdirSync(source, { withFileTypes: true })) {
    const from = join(source, entry.name),
      to = join(destination, entry.name);
    if (entry.isDirectory()) {
      if (statIfPresent(to)?.isSymbolicLink())
        throw new Error(`Unexpected nested projection link: ${to}`);
      changed += syncPublicProjection(from, to);
    } else if (entry.isFile()) {
      const existing = statIfPresent(to);
      if (existing && !existing.isFile()) throw new Error(`Unexpected projection entry: ${to}`);
      if (!existing || !readFileSync(from).equals(readFileSync(to))) {
        copyFileSync(from, to);
        changed++;
      }
    } else {
      throw new Error(`Unsupported public source entry: ${from}`);
    }
  }
  return changed;
}
