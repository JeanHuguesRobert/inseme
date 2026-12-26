#!/usr/bin/env node
/**
 * Targeted reconciliation of an already retained own Interaction Packet.
 * Input: JSON {source: pinned GitHub URI, instance: attested targeted directory row}.
 * Default: prepare a summary, no writes. --sql returns the administrative plan
 * on the authorized private operator channel; never send it to public logs.
 */
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { parsePacketYaml } from "../packages/cop-kernel/src/projections/interactionCase.js";
import {
  planRetainedOwnInteraction,
  renderSituatedDocumentaryImportSql,
} from "../packages/cop-host/src/entities/documentary-register.js";

const registers = new Map([
  ["JeanHuguesRobert/JeanHuguesRobert", "public"],
  ["JeanHuguesRobert/registre-mariani", "private"],
]);
const observer = Object.freeze({
  observerRef: "twin:jhn",
  observerSlug: "jhn",
  observerId: "00000000-0000-0000-0000-000000000001",
  actorRef: "agent:jhn",
  principalRef: "principal:jhn",
});
const packetPath = /^interaction_packets\/packets\/\d{4}\/[a-zA-Z0-9_.-]+\.yaml$/;
const revisionPattern = /^[0-9a-f]{40}$/;
function githubApi(route) {
  try {
    return JSON.parse(
      execFileSync("gh", ["api", "--method", "GET", route], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        timeout: 20000,
        maxBuffer: 2 * 1024 * 1024,
      })
    );
  } catch {
    throw new Error("source read unavailable");
  }
}
const appearancePath =
  /^appearance-log\/[a-z][a-z0-9-]{0,30}\/\d{4}\/(?:0[1-9]|1[0-2])\/segment-\d{4}\.jsonl$/;
const supplementalPath = /^interaction_packets\/evidence\/\d{4}\/[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/;

function createGithubRegisterReader(api) {
  const custody = new Map();
  return async ({ repository, revision, path }, allowedPath, visibility) => {
    if (!registers.has(repository) || !revisionPattern.test(revision) || !allowedPath.test(path))
      throw new Error("source outside authorized register path");
    // Do not fetch restricted evidence for an open packet.
    if (visibility === "open" && registers.get(repository) !== "public")
      throw new Error("evidence custody mismatch");
    if (!custody.has(repository)) {
      const repo = await api("repos/" + repository);
      if (
        repo.full_name !== repository ||
        repo.visibility !== registers.get(repository) ||
        repo.default_branch !== "main"
      )
        throw new Error("register custody mismatch");
      custody.set(repository, repo.visibility);
    }
    const file = await api("repos/" + repository + "/contents/" + path + "?ref=" + revision);
    if (
      file.type !== "file" ||
      file.path !== path ||
      file.encoding !== "base64" ||
      !revisionPattern.test(file.sha) ||
      typeof file.content !== "string"
    )
      throw new Error("source file not verified");
    return {
      verified: true,
      repositoryVisibility: custody.get(repository),
      blob: file.sha,
      bytes: Buffer.from(file.content, "base64"),
    };
  };
}

function packetReader(read) {
  return async (loc) => {
    const { bytes, ...source } = await read(loc, packetPath);
    let packet;
    try {
      packet = parsePacketYaml(bytes.toString("utf8"));
    } catch {
      throw new Error("packet YAML invalid");
    }
    return { ...source, packet };
  };
}

export function createGithubPacketReader(api = githubApi) {
  return packetReader(createGithubRegisterReader(api));
}

export async function prepareRetainedInteraction(
  input,
  { api = githubApi, now = new Date().toISOString() } = {}
) {
  const read = createGithubRegisterReader(api);
  const reader = packetReader(read);
  // Only the candidate must still match current main. Older immutable
  // references remain valid evidence for revision comparison.
  const source = input?.source;
  const result = await planRetainedOwnInteraction(
    {
      instance: input?.instance,
      source,
      readEvidence: async (loc) =>
        read(loc, loc.kind === "appearance" ? appearancePath : supplementalPath, loc.visibility),
      readPacket: async (loc) => {
        const read = await reader(loc);
        if (
          source ===
          "https://github.com/" + loc.repository + "/blob/" + loc.revision + "/" + loc.path
        ) {
          const current = await api(
            "repos/" + loc.repository + "/contents/" + loc.path + "?ref=main"
          );
          if (current.type !== "file" || current.path !== loc.path || current.sha !== read.blob)
            throw new Error("candidate packet is not the current source revision");
        }
        return read;
      },
    },
    { ...observer, recordedAt: now }
  );
  return result.status === "ready"
    ? {
        status: result.status,
        visibility: result.visibility,
        sql: renderSituatedDocumentaryImportSql(result.plan),
      }
    : { status: result.status, visibility: result.visibility };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    let input = "";
    for await (const chunk of process.stdin) {
      input += chunk;
      if (input.length > 1024 * 1024) throw new Error("input too large");
    }
    let request;
    try {
      request = JSON.parse(input);
    } catch {
      throw new Error("invalid request JSON");
    }
    const result = await prepareRetainedInteraction(request);
    if (!process.argv.includes("--sql")) delete result.sql;
    console.log(JSON.stringify(result));
  } catch (error) {
    // All deliberate errors above are fixed messages. No raw gh output or prose.
    console.error(
      JSON.stringify({ status: "blocked", reason: String(error.message).slice(0, 200) })
    );
    process.exitCode = 1;
  }
}
