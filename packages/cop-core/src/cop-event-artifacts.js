/**
 * Immutable artifact store + visibility projection (Inseme #28).
 *
 * Artifacts hold heavy/raw bytes; events keep only hash + ref.
 * No secrets in refs or logs — refs are content-addressed paths.
 */

import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { gzipSync, gunzipSync } from "node:zlib";

/** Visibility rank: higher can see lower-or-equal public tiers. */
const VISIBILITY_RANK = {
  open: 0,
  redacted: 1,
  restricted: 2,
  sealed: 3,
  opaque_but_escrowed: 4,
};

/**
 * Content-addressed hash of raw bytes or string.
 * @param {string|Buffer|Uint8Array} body
 * @returns {string} sha256:<hex>
 */
export function hashArtifactBody(body) {
  const buf = Buffer.isBuffer(body)
    ? body
    : body instanceof Uint8Array
      ? Buffer.from(body)
      : Buffer.from(String(body), "utf8");
  return `sha256:${createHash("sha256").update(buf).digest("hex")}`;
}

/**
 * In-memory artifact store (tests / short-lived workers).
 */
export function createMemoryArtifactStore() {
  /** @type {Map<string, { hash: string, body: Buffer, content_type: string, created_at: string }>} */
  const blobs = new Map();

  return {
    kind: "memory_artifacts",

    /**
     * @param {string|Buffer|Uint8Array} body
     * @param {{ content_type?: string, prefix?: string }} [opts]
     */
    put(body, opts = {}) {
      const buf = Buffer.isBuffer(body)
        ? body
        : body instanceof Uint8Array
          ? Buffer.from(body)
          : Buffer.from(String(body), "utf8");
      const hash = hashArtifactBody(buf);
      const ref = opts.prefix || `artifact:sha256:${hash.slice("sha256:".length)}`;
      if (!blobs.has(ref)) {
        blobs.set(ref, {
          hash,
          body: buf,
          content_type: opts.content_type || "application/octet-stream",
          created_at: new Date().toISOString(),
        });
      }
      return { ok: true, artifact_ref: ref, payload_hash: hash, bytes: buf.length };
    },

    get(ref) {
      const row = blobs.get(ref);
      if (!row) return null;
      return {
        artifact_ref: ref,
        payload_hash: row.hash,
        content_type: row.content_type,
        body: Buffer.from(row.body),
        created_at: row.created_at,
      };
    },

    has(ref) {
      return blobs.has(ref);
    },
  };
}

// Android/Termux disallows hard links in its private app filesystem. Use
// atomic rename under a per-object, exclusive publication lock. All Android
// writers of this binding cooperate; a stranded lock fails closed if the
// object is absent. Never delete an unknown owner's lock automatically.
function publishAndroidArtifact(tmp, filePath) {
  const lock = `${filePath}.publish-lock`;
  try {
    fs.mkdirSync(lock, { mode: 0o700 });
  } catch (error) {
    if (error.code !== "EEXIST") throw error;
    if (fs.existsSync(filePath)) return;
    throw Error("artifact_publication_busy");
  }
  try {
    if (!fs.existsSync(filePath)) fs.renameSync(tmp, filePath);
  } finally {
    fs.rmdirSync(lock);
  }
}

/** Publish a complete file without replacing an earlier object or sidecar. */
function publishArtifactFile(filePath, bytes) {
  const tmp = `${filePath}.${randomUUID()}.tmp`;
  let fd;
  try {
    fd = fs.openSync(tmp, "wx", 0o600);
    fs.writeFileSync(fd, bytes);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = undefined;
    if (process.platform === "android") publishAndroidArtifact(tmp, filePath);
    else {
      try {
        fs.linkSync(tmp, filePath);
      } catch (error) {
        if (error.code !== "EEXIST") throw error;
      }
    }
    // POSIX directory durability; Windows does not support opening a directory
    // for fsync through this API. The complete file is still published atomically.
    if (process.platform !== "win32") {
      const dir = fs.openSync(path.dirname(filePath), "r");
      try {
        fs.fsyncSync(dir);
      } finally {
        fs.closeSync(dir);
      }
    }
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
    fs.rmSync(tmp, { force: true });
  }
}

/**
 * Filesystem artifact store. The digest is always over logical (uncompressed)
 * bytes. Layout, suffix, encoding and optional sidecars are physical bindings.
 * Defaults preserve the existing sharded .bin layout and reference syntax.
 * A flat binding can mount an existing content-addressed archive in place.
 * @param {{rootDir:string,layout?:'sharded'|'flat',compression?:'none'|'gzip',
 * suffix?:string,sidecars?:boolean,contentType?:string,readOnly?:boolean}} options
 */
export function createFsArtifactStore(options) {
  if (!options?.rootDir) throw new Error("rootDir required");
  const rootDir = path.resolve(options.rootDir);
  const {
    layout = "sharded",
    compression = "none",
    sidecars = true,
    contentType = "application/octet-stream",
    readOnly = false,
  } = options;
  const suffix = options.suffix ?? (compression === "gzip" ? ".bin.gz" : ".bin");
  if (
    !["sharded", "flat"].includes(layout) ||
    !["none", "gzip"].includes(compression) ||
    !/^\.[a-z0-9]+(?:\.[a-z0-9]+)*$/i.test(suffix)
  )
    throw Error("invalid_artifact_binding");
  if (!readOnly) fs.mkdirSync(rootDir, { recursive: true, mode: 0o700 });

  function pathForHash(hex) {
    return path.join(
      rootDir,
      ...(layout === "sharded" ? [hex.slice(0, 2)] : []),
      `${hex}${suffix}`
    );
  }
  function read(ref) {
    const m = String(ref).match(/^artifact:file:sha256:([a-f0-9]{64})$/);
    if (!m) return null;
    const filePath = pathForHash(m[1]);
    let encoded;
    try {
      encoded = fs.readFileSync(filePath);
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw error;
    }
    const body = compression === "gzip" ? gunzipSync(encoded) : encoded;
    const hash = `sha256:${m[1]}`;
    if (hashArtifactBody(body) !== hash) throw Error("artifact_integrity_mismatch");
    let meta = {};
    if (sidecars) {
      try {
        meta = JSON.parse(fs.readFileSync(`${filePath}.meta.json`, "utf8"));
      } catch (error) {
        if (error.code !== "ENOENT") throw error;
      }
      if (
        (meta.payload_hash != null && meta.payload_hash !== hash) ||
        (meta.bytes != null && meta.bytes !== body.length) ||
        (meta.artifact_ref != null && meta.artifact_ref !== ref)
      )
        throw Error("artifact_metadata_mismatch");
    }
    return {
      artifact_ref: ref,
      payload_hash: hash,
      content_type: meta.content_type || contentType,
      body,
      created_at: meta.created_at || null,
    };
  }

  return {
    kind: "fs_artifacts",
    rootDir,
    put(body, opts = {}) {
      if (readOnly) throw Error("artifact_store_read_only");
      const buf = Buffer.isBuffer(body)
        ? body
        : body instanceof Uint8Array
          ? Buffer.from(body)
          : Buffer.from(String(body), "utf8");
      const hash = hashArtifactBody(buf),
        hex = hash.slice("sha256:".length);
      const filePath = pathForHash(hex),
        ref = `artifact:file:sha256:${hex}`;
      fs.mkdirSync(path.dirname(filePath), { recursive: true, mode: 0o700 });
      if (!fs.existsSync(filePath))
        publishArtifactFile(filePath, compression === "gzip" ? gzipSync(buf) : buf);
      // A pre-existing name is not proof of correct content. Refuse corruption
      // rather than overwrite it or manufacture a successful receipt.
      if (!read(ref)) throw Error("artifact_missing_after_publish");
      const metaPath = `${filePath}.meta.json`;
      if (sidecars && !fs.existsSync(metaPath))
        publishArtifactFile(
          metaPath,
          Buffer.from(
            JSON.stringify({
              artifact_ref: ref,
              payload_hash: hash,
              content_type: opts.content_type || contentType,
              created_at: new Date().toISOString(),
              bytes: buf.length,
            })
          )
        );
      if (!read(ref)) throw Error("artifact_missing_after_publish");
      return { ok: true, artifact_ref: ref, payload_hash: hash, bytes: buf.length };
    },
    get: read,
    has(ref) {
      return read(ref) != null;
    },
  };
}

/**
 * Whether a viewer clearance can see an event at eventVisibility.
 * @param {string} eventVisibility
 * @param {string} viewerClearance  max visibility the viewer may read
 */
export function canViewVisibility(eventVisibility, viewerClearance) {
  const ev = VISIBILITY_RANK[eventVisibility];
  const vc = VISIBILITY_RANK[viewerClearance];
  if (ev == null || vc == null) return false;
  return ev <= vc;
}

/**
 * Project an event for a viewer: strip/redact payload when not allowed.
 * Causal existence (event_id, topic, origin_ref, hashes) is preserved.
 *
 * @param {object} event
 * @param {{ viewer_clearance?: string, include_payload?: boolean }} [opts]
 */
export function projectEventForViewer(event, opts = {}) {
  const clearance = opts.viewer_clearance || "open";
  const visibility = event.visibility || "restricted";
  const allowed = canViewVisibility(visibility, clearance);

  const base = {
    schema: event.schema,
    event_id: event.event_id,
    event_type: event.event_type,
    topic: event.topic,
    time: event.time,
    origin_ref: event.origin_ref,
    actor_ref: event.actor_ref,
    visibility,
    epistemic_status: event.epistemic_status,
    payload_hash: event.payload_hash,
    artifact_ref: event.artifact_ref,
    visibility_allowed: allowed,
  };

  if (!allowed) {
    return {
      ...base,
      payload: null,
      payload_redacted: true,
      meta: { projection: "redacted_visibility" },
    };
  }

  if (visibility === "redacted" || opts.include_payload === false) {
    return {
      ...base,
      payload: summarizePayload(event.payload),
      payload_redacted: true,
      meta: { projection: "summary_only" },
    };
  }

  return {
    ...base,
    payload: event.payload,
    payload_redacted: false,
    meta: event.meta || {},
  };
}

function summarizePayload(payload) {
  if (!payload || typeof payload !== "object") return {};
  return {
    summary: payload.summary || null,
    github_event: payload.github_event || null,
    action: payload.action || null,
    repository: payload.repository || null,
  };
}

/**
 * Externalize raw body: always hash; store full body when over threshold or force.
 *
 * @param {string|Buffer} rawBody
 * @param {ReturnType<typeof createMemoryArtifactStore>} artifactStore
 * @param {{ threshold_bytes?: number, force?: boolean, content_type?: string }} [opts]
 */
export function externalizeRawBody(rawBody, artifactStore, opts = {}) {
  const threshold = opts.threshold_bytes ?? 8 * 1024;
  const buf = Buffer.isBuffer(rawBody) ? rawBody : Buffer.from(String(rawBody), "utf8");
  const hash = hashArtifactBody(buf);
  if (!opts.force && buf.length < threshold) {
    return {
      ok: true,
      externalized: false,
      payload_hash: hash,
      artifact_ref: null,
      bytes: buf.length,
    };
  }
  const put = artifactStore.put(buf, {
    content_type: opts.content_type || "application/json",
  });
  return {
    ok: put.ok,
    externalized: true,
    payload_hash: put.payload_hash,
    artifact_ref: put.artifact_ref,
    bytes: put.bytes,
  };
}

export function newOpaqueRef() {
  return `artifact:opaque:${randomUUID()}`;
}
