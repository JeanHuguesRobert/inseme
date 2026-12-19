// scripts/lib/config.js
//
// loadConfig() :
// - reads the Vault (instance_config) and local runtime configuration;
// - never writes Vault rows or local files.
//
// Vault repair and local-to-Vault promotion are explicit operations. A
// configuration read must remain safe for health checks, dry-runs and periodic
// hygiene audits.
//
// Politique secrets :
// - si valeur paraît sensible : on force is_secret=true en DB (NULL/false -> true), jamais l'inverse
// - on signale les passages à is_secret=true sans afficher le secret
//
// IMPORTANT .env : évitez "KEY = value" (espaces). Utilisez "KEY=value".

import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";
import path from "path";
import process from "node:process";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

dotenv.config({ path: path.join(__dirname, "..", "..", ".env"), quiet: true });
dotenv.config({ path: path.join(__dirname, "..", "..", "..", "..", ".env"), quiet: true });

// ============================================================================
// 1) MAPPINGS EXPLICITES
// ============================================================================

export const ENV_KEY_MAPPING = {
  // App / Netlify
  app_url: ["APP_URL", "VITE_APP_URL", "URL", "DEPLOY_PRIME_URL"],
  app_base_url: ["APP_BASE_URL", "DEPLOY_URL", "URL"],

  // Identité (front/back)
  city_name: ["CITY_NAME", "VITE_CITY_NAME"],
  city_tagline: ["CITY_TAGLINE", "VITE_CITY_TAGLINE"],
  bot_name: ["BOT_NAME", "VITE_BOT_NAME"],
  contact_email: ["CONTACT_EMAIL", "VITE_CONTACT_EMAIL"],
  facebook_page_url: ["FACEBOOK_PAGE_URL", "VITE_FACEBOOK_PAGE_URL"],

  // Map (si vous la stockez en texte)
  map_default_center: ["MAP_DEFAULT_CENTER", "VITE_MAP_DEFAULT_CENTER"],

  // Supabase
  supabase_url: ["SUPABASE_URL", "VITE_SUPABASE_URL"],
  supabase_service_role_key: ["SUPABASE_SERVICE_ROLE_KEY"],
  supabase_anon_key: ["SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"],
  // Olé Olé participant-cookie HMAC key. It is generated and stored in the
  // Agent JHN vault; Netlify retains only the Supabase bootstrap pair.
  oleole_session_secret: ["OLEOLE_SESSION_SECRET"],
  postgres_url: ["POSTGRES_URL"],
  database_url: ["DATABASE_URL"],

  // Providers IA
  openai_api_key: ["OPENAI_API_KEY"],
  openai_admin_key: ["OPENAI_ADMIN_KEY"], // Org Admin API (usage/costs) — not for chat completions
  openai_model: ["OPENAI_MODEL", "OPENAI_CHAT_MODEL"],
  openai_moderation_model: ["OPENAI_MODERATION_MODEL"],
  anthropic_api_key: ["ANTHROPIC_API_KEY"],
  anthropic_model: ["ANTHROPIC_MODEL"],
  zai_api_key: ["ZAI_API_KEY"],
  openrouter_api_key: ["OPENROUTER_API_KEY"],
  mistral_api_key: ["MISTRAL_API_KEY", "MAGISTRAL_API_KEY"],
  gemini_api_key: ["GEMINI_API_KEY"],
  google_filesearch_api_key: ["GOOGLE_FILESEARCH_API_KEY", "GEMINI_API_KEY"],
  context7_api_key: ["CONTEXT7_API_KEY"],
  legalize_api_key: ["LEGALIZE_API_KEY"],
  axiom_token: ["AXIOM_TOKEN", "VITE_AXIOM_TOKEN"],
  axiom_org_id: ["AXIOM_ORG_ID", "VITE_AXIOM_ORG_ID"],
  gradium_api_key: ["GRADIUM_API_KEY"],
  cartesia_api_key: ["CARTESIA_API_KEY"],
  // Cogentia system bearer — edge has no inseme/.env FS; vault is edge authority
  cogentia_api_key: ["COGENTIA_API_KEY"],
  cogentia_blackboard_upsert_token: ["COGENTIA_BLACKBOARD_UPSERT_TOKEN"],
  // Cogentia MCP Agent JHN attested mutate (Phase 5) — secret; never public
  cogentia_mcp_jhn_token: ["COGENTIA_MCP_JHN_TOKEN"],
  cogentia_mcp_jhn_mutate: ["COGENTIA_MCP_JHN_MUTATE"],
  cogentia_mcp_url: ["COGENTIA_MCP_URL"],
  // JHN Edge-to-COP bearer; secret, stored in the instance vault rather than Netlify.
  jhn_cop_capability: ["JHN_COP_CAPABILITY"],
  // JHN NASA authorization subjects; UUIDs are server-only instance configuration.
  nasa_principal_subject: ["NASA_PRINCIPAL_SUBJECT"],
  nasa_operator_subjects: ["NASA_OPERATOR_SUBJECTS"],

  // Agent JHN WhatsApp (Cogentia adapter; config/PII — not Baileys session files)
  // Session material stays on workstation under STATE_DIR (registre-mariani/runtime/…).
  agent_jhn_whatsapp_allowed_self_jid: ["AGENT_JHN_WHATSAPP_ALLOWED_SELF_JID"],
  agent_jhn_whatsapp_mode: ["AGENT_JHN_WHATSAPP_MODE"],
  agent_jhn_whatsapp_send_enabled: ["AGENT_JHN_WHATSAPP_SEND_ENABLED"],
  agent_jhn_whatsapp_notice_url: ["AGENT_JHN_WHATSAPP_NOTICE_URL"],
  agent_jhn_whatsapp_state_dir: ["AGENT_JHN_WHATSAPP_STATE_DIR"],
  agent_jhn_whatsapp_preferred_self_peer: ["AGENT_JHN_WHATSAPP_PREFERRED_SELF_PEER"],
  agent_jhn_whatsapp_grant_id: ["AGENT_JHN_WHATSAPP_USAGE_GRANT_ID", "AGENT_JHN_WHATSAPP_GRANT_ID"],
  agent_jhn_whatsapp_mandate_id: ["AGENT_JHN_WHATSAPP_MANDATE_ID"],

  // GitHub
  github_token: ["GITHUB_TOKEN"],
  github_client_id: ["GITHUB_CLIENT_ID"],
  github_client_secret: ["GITHUB_CLIENT_SECRET"],
  github_repo: ["GITHUB_REPO"],

  // Facebook OAuth / App
  facebook_app_id: ["FACEBOOK_APP_ID", "VITE_FACEBOOK_APP_ID"],
  facebook_client_secret: ["FACEBOOK_CLIENT_SECRET"],
  facebook_token: ["FACEBOOK_TOKEN"],

  // Tunnels
  cloudflare_tunnel_token: ["CLOUDFLARE_TUNNEL_TOKEN"],
  cloudflare_domain: ["CLOUDFLARE_DOMAIN"],
  tunnel_url: ["TUNNEL_URL"],
  tunnel_control_secret: ["TUNNEL_CONTROL_SECRET", "NGROK_CONTROL_SECRET"],

  // Ngrok
  ngrok_auth_token: ["NGROK_AUTH_TOKEN"],

  // Ports
  platform_port: ["PLATFORM_PORT", "PORT"],
  proxy_port: ["PROXY_PORT"],

  // Rooms
  bar_room_slug: ["BAR_ROOM_SLUG", "ROOM_SLUG", "VITE_ROOM_SLUG"],

  // Divers (selon votre .env)
  mairie_corte_google_maps_key: ["MAIRIE_CORTE_GOOGLE_MAPS_KEY"],
  brave_search_api_key: ["BRAVE_SEARCH_API_KEY"],
  huggingface_api_key: ["HUGGINGFACE_API_KEY"],
  edenai_key: ["EDENAI_KEY"],
  pinecone_api_key: ["PINECONE_API_KEY"],
  chromatic_project_token: ["CHROMATIC_PROJECT_TOKEN"],
  assistant_cloud_api_key: ["ASSISTANT_CLOUD_API_KEY"],
  assistant_cloud_api_url: ["ASSISTANT_CLOUD_API_URL"],
  gradium_voice_id: ["GRADIUM_VOICE_ID"],
  cartesia_voice_id: ["CARTESIA_VOICE_ID"],
  magistral_api_key: ["MAGISTRAL_API_KEY"],
  magistral_embeddings_enabled: ["MAGISTRAL_EMBEDDINGS_ENABLED"],
  magistral_embedding_provider: ["MAGISTRAL_EMBEDDING_PROVIDER"],
  magistral_embedding_model: ["MAGISTRAL_EMBEDDING_MODEL"],
  magistral_embedding_dimensions: ["MAGISTRAL_EMBEDDING_DIMENSIONS"],
  magistral_embedding_policy: ["MAGISTRAL_EMBEDDING_POLICY"],
  magistral_embedding_timeout_ms: ["MAGISTRAL_EMBEDDING_TIMEOUT_MS"],
  // Workstation-only network settings — do NOT map into instance vault by default
  // (http_proxy / https_proxy / proxy_url break browser dogfood via CSP if pushed).
  // http_proxy: ["HTTP_PROXY"],
  // https_proxy: ["HTTPS_PROXY"],
  // proxy_url: ["VITE_PROXY_URL", "PROXY_URL"],
  db_ssl_mode: ["DB_SSL_MODE"],
  debug: ["DEBUG"],

  // COP
  cop_network_id: ["COP_NETWORK_ID"],
  cop_node_id: ["COP_NODE_ID"],
  cop_base_url: ["COP_BASE_URL"],
};

// ============================================================================
// 2) AUTO-DÉCOUVERTE (whitelist)
// ============================================================================

const AUTO_ENV_PREFIXES = [
  "VITE_",
  "SUPABASE_",
  "OPENAI_",
  "ANTHROPIC_",
  "ZAI_",
  "MISTRAL_",
  "MAGISTRAL_",
  "GEMINI_",
  "GOOGLE_",
  "GITHUB_",
  "FACEBOOK_",
  "NGROK_",
  "CLOUDFLARE_",
  "TUNNEL_",
  "BRAVE_",
  "HUGGINGFACE_",
  "GROK_",
  "GROC_",
  "EDENAI_",
  "PINECONE_",
  "CHROMATIC_",
  "ASSISTANT_CLOUD_",
  "COP_",
  "POSTGRES_",
  "DATABASE_",
  "AXIOM_",
  "GRADIUM_",
  "CARTESIA_",
  "OPENROUTER_",
  "CONTEXT7_",
  "LEGALIZE_",
  // Not HTTP_/HTTPS_ — those are workstation proxies (see WORKSTATION_ONLY_ENV)
  "DB_",
];

/** Env names that must never be copied into instance_config (machine/network only). */
const WORKSTATION_ONLY_ENV = new Set([
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "http_proxy",
  "https_proxy",
  "PROXY_URL",
  "VITE_PROXY_URL",
  "VITE_USE_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
]);

const AUTO_ENV_KEYS = new Set([
  "APP_URL",
  "URL",
  "DEPLOY_URL",
  "DEPLOY_PRIME_URL",
  "DATABASE_URL",
  "POSTGRES_URL",
  "DEBUG",
  "HTTP_PROXY",
  "HTTPS_PROXY",
]);

/** Values that must never be treated as real secrets/config in the vault. */
function isPlaceholderValue(value) {
  if (value === null || value === undefined) return true;
  const s = String(value).trim();
  if (s === "") return true;
  if (/^your_[a-z0-9_]+/i.test(s)) return true;
  if (/^(xxx+|changeme|replace_me|remplacer|placeholder|todo|tbd)$/i.test(s)) return true;
  if (/^sk-ant-api\d*-?your/i.test(s)) return true;
  // Local Magistral toy key sometimes left as "sesame"
  if (s.toLowerCase() === "sesame") return true;
  return false;
}

function hasOwn(obj, k) {
  return Object.prototype.hasOwnProperty.call(obj, k);
}

function isDefinedNonEmpty(v) {
  return v !== null && v !== undefined && String(v) !== "";
}

function shouldAutoIncludeEnvVar(envName) {
  if (WORKSTATION_ONLY_ENV.has(envName)) return false;
  if (AUTO_ENV_KEYS.has(envName)) return true;
  return AUTO_ENV_PREFIXES.some((p) => envName.startsWith(p));
}

function envNameToKey(envName) {
  return envName.toLowerCase();
}

function getEnvRawByName(envName) {
  const v = process.env[envName];
  return isDefinedNonEmpty(v) ? v : null;
}

function parseValue(value, key) {
  if (value === null || value === undefined || value === "") return null;
  if (value === "true") return true;
  if (value === "false") return false;

  if (/_(?:ms|ttl|days|count|size|limit|max|min|port|zoom)$/i.test(key)) {
    const num = Number(value);
    if (!Number.isNaN(num)) return num;
  }
  return value;
}

/**
 * Env explicit = valeurs réellement présentes dans .env (explicites + auto whitelist).
 * Priorité : non-VITE > VITE.
 * Skip empty / placeholder values so vault never pretends a key exists.
 */
function buildEnvExplicit() {
  const envExplicit = {};
  const sources = {};

  // 1) Mappings explicites (alias multiples)
  for (const [key, envNames] of Object.entries(ENV_KEY_MAPPING)) {
    for (const envName of envNames) {
      const raw = getEnvRawByName(envName);
      if (raw === null || isPlaceholderValue(raw)) continue;

      if (hasOwn(envExplicit, key)) {
        const alreadyFromVite = String(sources[key] || "").startsWith("VITE_");
        const currentIsVite = envName.startsWith("VITE_");
        if (alreadyFromVite && !currentIsVite) {
          envExplicit[key] = parseValue(raw, key);
          sources[key] = envName;
        }
        continue;
      }

      envExplicit[key] = parseValue(raw, key);
      sources[key] = envName;
      break;
    }
  }

  // 2) Auto whitelist — full workstation dump (complete copy policy)
  for (const [envName, raw] of Object.entries(process.env)) {
    if (!shouldAutoIncludeEnvVar(envName)) continue;
    if (!isDefinedNonEmpty(raw) || isPlaceholderValue(raw)) continue;

    let key = envNameToKey(envName);

    if (envName.startsWith("VITE_")) {
      key = envNameToKey(envName.slice(5));
      if (hasOwn(envExplicit, key)) continue; // non-VITE déjà prioritaire
    }

    if (hasOwn(envExplicit, key)) continue;

    envExplicit[key] = parseValue(raw, key);
    sources[key] = envName;
  }

  // Do not mirror Z.AI credentials under anthropic_* names (avoids false "we have Anthropic")
  if (envExplicit.zai_api_key && envExplicit.anthropic_auth_token === envExplicit.zai_api_key) {
    delete envExplicit.anthropic_auth_token;
  }
  if (envExplicit.anthropic_base_url && String(envExplicit.anthropic_base_url).includes("z.ai")) {
    // Z.AI routing belongs with zai_*; keep vault honest about Anthropic
    delete envExplicit.anthropic_base_url;
  }
  if (isPlaceholderValue(envExplicit.anthropic_api_key)) {
    delete envExplicit.anthropic_api_key;
  }

  // 3) Any remaining process.env keys that look like app config (A-Z_) and are not
  //    shell noise — only when FULL_ENV_VAULT_COPY=1 or always for known safe patterns.
  //    Default: already covered by prefixes; MAGISTRAL_/AXIOM_/etc. added above.

  return envExplicit;
}

// ============================================================================
// 3) SUPABASE VAULT
// ============================================================================

let configCache = null;
let vaultChecked = false;
let _supabaseVault = null;

function getSupabaseForVault() {
  if (_supabaseVault) return _supabaseVault;

  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (url && key) {
    _supabaseVault = createClient(url, key, { auth: { persistSession: false } });
  }
  return _supabaseVault;
}

// ============================================================================
// 4) SECRET DETECTION + SAFE LOG
// ============================================================================

function looksLikeJwt(s) {
  return /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(s);
}
function looksLikeBase64ishLong(s) {
  if (s.length < 32) return false;
  if (/\s/.test(s)) return false;
  return /^[A-Za-z0-9+/=_-]+$/.test(s);
}
function looksLikeOpenAIKey(s) {
  return /^sk-[A-Za-z0-9]{16,}/.test(s) || /^rk-[A-Za-z0-9]{16,}/.test(s);
}
function looksLikeDbUrl(s) {
  return /^(postgres(ql)?:\/\/|mongodb(\+srv)?:\/\/|mysql:\/\/|mariadb:\/\/|rediss?:\/\/)/i.test(s);
}
function looksLikePrivateKeyBlock(s) {
  return /-----BEGIN (?:RSA |EC |OPENSSH |PRIVATE )?KEY-----/.test(s);
}

function inferSecretFromKey(key) {
  const k = String(key).toLowerCase();
  const strong = [
    "password",
    "passwd",
    "secret",
    "token",
    "api_key",
    "private_key",
    "service_role",
    "client_secret",
    "signing",
    "hmac",
    "jwt",
  ];
  if (strong.some((t) => k.includes(t))) return true;
  if (k.includes("key")) return true;
  if (k.includes("auth")) return true;
  if (k.includes("database") || k.includes("postgres")) return true;
  return false;
}

function inferSecretFromValue(value) {
  if (value === null || value === undefined) return false;
  const s = String(value);
  if (looksLikeDbUrl(s)) return true;
  if (looksLikePrivateKeyBlock(s)) return true;
  if (looksLikeOpenAIKey(s)) return true;
  if (looksLikeJwt(s)) return true;
  if (looksLikeBase64ishLong(s)) return true;
  if (/^gh[pousr]_[A-Za-z0-9_]{20,}$/.test(s)) return true;
  return false;
}

function isSecret(key, value) {
  return inferSecretFromKey(key) || inferSecretFromValue(value);
}

function maskValue(v) {
  if (v === null || v === undefined) return String(v);
  const s = String(v);
  if (s.length <= 8) return "********";
  return `${s.slice(0, 4)}…${s.slice(-2)}`;
}

// ============================================================================
// 5) VAULT LOAD / REPAIR / UPSERT
// ============================================================================

async function loadFromVault() {
  const supabase = getSupabaseForVault();
  if (!supabase) return {};

  const { data, error } = await supabase
    .from("instance_config")
    .select("key, value, value_json")
    .order("key");

  if (error) {
    if (error.code === "42P01" || error.message?.includes("does not exist")) {
      console.log("[config] Vault non disponible (table instance_config absente)");
      return {};
    }
    console.warn("[config] Erreur vault:", error.message);
    return {};
  }

  const config = {};
  for (const row of data || []) {
    if (row.value_json !== null && row.value_json !== undefined) {
      config[row.key] = row.value_json;
    } else if (row.value !== null && row.value !== undefined && row.value !== "") {
      config[row.key] = parseValue(row.value, row.key);
    } else {
      config[row.key] = null;
    }
  }

  console.log(`[vault] ${Object.keys(config).length} configs chargées depuis le vault`);
  return config;
}

/**
 * Répare is_secret=NULL uniquement pour les entrées suspectes.
 * Ne touche PAS aux autres NULL (vous les corrigerez à la main).
 */
async function repairNullSecretsIfSuspect() {
  const supabase = getSupabaseForVault();
  if (!supabase) return;

  const { data, error } = await supabase
    .from("instance_config")
    .select("key, value, value_json, is_secret")
    .is("is_secret", null);

  if (error) {
    console.warn("[vault] Erreur lecture NULL secrets:", error.message);
    return;
  }

  const rows = data || [];
  if (rows.length === 0) return;

  const keysToForce = [];
  for (const r of rows) {
    const val =
      r.value_json !== null && r.value_json !== undefined
        ? JSON.stringify(r.value_json)
        : r.value !== null && r.value !== undefined
          ? String(r.value)
          : null;

    if (isSecret(r.key, val)) {
      keysToForce.push(r.key);
    }
  }

  if (keysToForce.length === 0) {
    console.log(`[vault] is_secret=NULL: ${rows.length} lignes, aucune jugée suspecte`);
    return;
  }

  const nowIso = new Date().toISOString();
  const { error: updErr } = await supabase
    .from("instance_config")
    .update({ is_secret: true, is_public: false, updated_at: nowIso })
    .in("key", keysToForce);

  if (updErr) {
    console.warn("[vault] Erreur correction NULL->true:", updErr.message);
    return;
  }

  console.warn(
    `[vault][security] is_secret forcé à true pour ${keysToForce.length} clés (anciennement NULL)`
  );
}

async function uploadToVault(vars) {
  const supabase = getSupabaseForVault();
  if (!supabase) return;

  const keys = Object.keys(vars);
  if (keys.length === 0) return;

  console.log(`[vault] Upload de ${keys.length} configs au vault`);

  const { data: existingRows, error: fetchErr } = await supabase
    .from("instance_config")
    .select("key, value, value_json, version, category, is_secret, is_public")
    .in("key", keys);

  if (fetchErr) throw fetchErr;

  const existingByKey = {};
  for (const r of existingRows || []) existingByKey[r.key] = r;

  const nowIso = new Date().toISOString();
  const toUpsert = [];

  let inserted = 0;
  let updated = 0;
  let skipped = 0;
  let secretForced = 0;

  for (const k of keys) {
    const desired = vars[k];
    const existing = existingByKey[k];

    const incomingIsJson = desired !== null && typeof desired === "object";
    const incomingValue = incomingIsJson ? null : desired == null ? null : String(desired);
    const incomingJson = incomingIsJson ? desired : null;

    const incomingValueStr = incomingIsJson
      ? JSON.stringify(incomingJson)
      : incomingValue !== null
        ? String(incomingValue)
        : null;

    let storedValueStr = null;
    if (existing) {
      const storedIsJson = existing.value_json !== null && existing.value_json !== undefined;
      storedValueStr =
        existing.value !== null && existing.value !== undefined
          ? String(existing.value)
          : storedIsJson
            ? JSON.stringify(existing.value_json)
            : null;
    }

    const changed = !existing || storedValueStr !== incomingValueStr;

    // Politique: NULL/false -> true si suspect
    const suspectSecret = isSecret(k, incomingValueStr);
    const needsSecretForce = suspectSecret && existing?.is_secret !== true;

    if (!changed && !needsSecretForce) {
      skipped++;
      continue;
    }

    const ROOT_INSTANCE_ID = "00000000-0000-0000-0000-000000000001";
    const category = existing?.category ?? "general";

    const row = {
      instance_id: ROOT_INSTANCE_ID,
      key: k,
      category, // TOUJOURS présent (NOT NULL)
      value: incomingValue,
      value_json: incomingJson,
      updated_at: nowIso,
    };

    if (!existing) {
      row.description = null;
      row.is_secret = suspectSecret;
      row.is_public = !suspectSecret;
      row.previous_value = null;
      row.version = 1;
      row.created_at = nowIso;
      inserted++;
    } else {
      if (changed) {
        row.previous_value = storedValueStr;
        row.version = (existing.version ?? 1) + 1;
      } else {
        row.version = existing.version ?? 1;
      }

      if (needsSecretForce) {
        row.is_secret = true;
        row.is_public = false;
        secretForced++;
        console.warn(
          `[vault][security] is_secret forcé à true pour "${k}" (valeur: ${maskValue(incomingValueStr)})`
        );
      }

      updated++;
    }

    toUpsert.push(row);
  }

  if (toUpsert.length === 0) {
    console.log(`[vault] 0 upsert (tout est déjà à jour). skipped=${skipped}`);
    return;
  }

  const { error: upsertErr } = await supabase
    .from("instance_config")
    .upsert(toUpsert, { onConflict: "instance_id, key" });

  if (upsertErr) throw upsertErr;

  console.log(
    `[vault] upsert ok: inserted=${inserted}, updated=${updated}, skipped=${skipped}, is_secret_forced=${secretForced}`
  );
}

// ============================================================================
// 6) PUBLIC API
// ============================================================================

export async function loadConfig(forceRefresh = false) {
  if (!forceRefresh && configCache) return configCache;

  // 0) Env explicit (autodécouverte + mappings)
  const envExplicit = buildEnvExplicit();
  console.log(`[config] env explicite: ${Object.keys(envExplicit).length} clés`);

  // 1) Vault
  if (!vaultChecked || forceRefresh) {
    // Read-only snapshot. Do not repair classifications or align local values
    // here: callers use this path for normal runtime reads and dry-runs.
    const dbConfig = await loadFromVault();
    configCache = { ...dbConfig, ...envExplicit };

    vaultChecked = true;
  }

  console.log(`[config] ${Object.keys(configCache).length} configs chargées (runtime)`);
  return configCache;
}

/**
 * Push an object of vault keys → instance_config (service role required).
 * Values that look secret are stored with is_secret=true, is_public=false.
 */
export async function uploadConfig(vars) {
  await uploadToVault(vars || {});
}

/**
 * Push all explicit .env mappings into the vault (source of truth = process env / .env).
 * Complete-copy policy: every non-empty, non-placeholder key available on the workstation
 * (via mappings + whitelist prefixes) is upserted so the instance vault mirrors local capability.
 * Returns summary counts; never logs secret values.
 */
export async function pushEnvSecretsToVault({ clearEmptySecrets = true } = {}) {
  if (!getSupabaseForVault()) {
    throw new Error(
      "pushEnvSecretsToVault: SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY required (JHN project)"
    );
  }
  const envExplicit = buildEnvExplicit();
  // Secret metadata repair is a write and therefore belongs only to this
  // explicitly requested promotion path, never to loadConfig().
  await repairNullSecretsIfSuspect();
  // Never push VITE-only duplicates as separate public noise: buildEnvExplicit already collapses
  await uploadToVault(envExplicit);

  // Clear vault rows that are secret but now empty/placeholder in .env (e.g. anthropic)
  if (clearEmptySecrets) {
    const supabase = getSupabaseForVault();
    const { data: secretRows } = await supabase
      .from("instance_config")
      .select("key, value")
      .eq("is_secret", true);

    const toClear = [];
    for (const row of secretRows || []) {
      // If env has no real value for this vault key, null it out
      const fromEnv = envExplicit[row.key];
      const envNameUpper = row.key.toUpperCase();
      const rawEnv = process.env[envNameUpper] ?? process.env[`VITE_${envNameUpper}`] ?? null;
      const envMissingOrPlaceholder =
        (fromEnv === undefined || fromEnv === null || fromEnv === "") &&
        (rawEnv === null || isPlaceholderValue(rawEnv));

      if (envMissingOrPlaceholder && row.value) {
        // Only clear if it looks like a leftover placeholder in vault
        if (isPlaceholderValue(row.value) || String(row.value).length < 40) {
          toClear.push(row.key);
        }
      }
      // Explicit empty in .env for known key (anthropic_api_key=)
      if (rawEnv !== null && isPlaceholderValue(rawEnv) && row.value) {
        toClear.push(row.key);
      }
    }

    const uniqueClear = [...new Set(toClear)];
    if (uniqueClear.length > 0) {
      const ROOT_INSTANCE_ID = "00000000-0000-0000-0000-000000000001";
      const nowIso = new Date().toISOString();
      await supabase.from("instance_config").upsert(
        uniqueClear.map((key) => ({
          instance_id: ROOT_INSTANCE_ID,
          key,
          value: null,
          value_json: null,
          is_secret: true,
          is_public: false,
          updated_at: nowIso,
        })),
        { onConflict: "instance_id, key" }
      );
      console.log(`[vault] cleared empty/placeholder secrets: ${uniqueClear.join(", ")}`);
    }
  }

  const db = await loadFromVault();
  const secretKeys = Object.keys(envExplicit).filter((k) => isSecret(k, envExplicit[k]));
  return {
    envKeys: Object.keys(envExplicit).length,
    vaultKeys: Object.keys(db).length,
    secretKeys: secretKeys.length,
    secretKeyNames: secretKeys,
    pushedKeys: Object.keys(envExplicit).sort(),
  };
}

export function getConfig(key, defaultValue = undefined) {
  if (configCache && hasOwn(configCache, key)) {
    const v = configCache[key];
    if (v !== null && v !== undefined && v !== "") return v;
  }
  if (defaultValue !== undefined) return defaultValue;
  return null;
}

export function createSupabaseClient() {
  const url = process.env.SUPABASE_URL || getConfig("supabase_url");
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || getConfig("supabase_service_role_key");
  if (!url || !key) throw new Error("SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis");
  return createClient(url, key, { auth: { persistSession: false } });
}
