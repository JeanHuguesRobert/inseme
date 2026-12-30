import { createClient } from "@supabase/supabase-js";
import { CIVIC_ORIGINS } from "@inseme/cop-host/src/lib/instanceResolver.js";
import { ANONYMOUS_EMAIL } from "@inseme/cop-host/src/lib/permissions.js";

// The instance is supplied by the existing origin-resolved bootstrap, not a
// form field, an account's global profile, or the host's default instance.
function situatedInstance(instance) {
  const match = Object.entries(CIVIC_ORIGINS).find(
    ([host, binding]) =>
      instance?.source === "civic-origin" &&
      instance.instanceId === binding.instanceId &&
      instance.subdomain === binding.slug &&
      instance.metadata?.canonical_url === "https://" + host
  );
  if (!match) throw new Error("Instance citoyenne non résolue");
  return match[1].instanceId;
}

// Use the existing human session, but bind each read/write to its exact JWT.
// An account switch while a request is in flight must not change its actor.
// No second persisted auth session, refresh process or new identity store.
export function bindCivicProfileSession(client, instance, session, factory = createClient) {
  situatedInstance(instance);
  const token = session?.access_token;
  if (!token || !session?.user?.id) throw new Error("Session personnelle indisponible");
  const bound = factory(instance.supabaseUrl, instance.supabaseAnonKey, {
    accessToken: async () => token,
  });
  return {
    auth: { getUser: () => client.auth.getUser(token) },
    rpc: (...args) => bound.rpc(...args),
    from: (...args) => bound.from(...args),
  };
}

// Also used for presentation; verifiedAccount checks the current Auth service
// response again before any civic RPC.
export function isPersonalCivicAccount(user) {
  return Boolean(user?.id && !user.is_anonymous && user.email?.toLowerCase() !== ANONYMOUS_EMAIL);
}

async function verifiedAccount(client, accountId) {
  const { data, error } = await client.auth.getUser();
  const user = data?.user;
  if (error || !isPersonalCivicAccount(user) || user.id !== accountId) {
    throw new Error("Connectez-vous avec votre compte personnel.");
  }
}

export async function readCivicProfile(client, instance, accountId) {
  const instanceId = situatedInstance(instance);
  await verifiedAccount(client, accountId);
  const { data: attribution, error } = await client.rpc("civic_contribution_attribution", {
    p_instance_id: instanceId,
  });
  if (error || !Array.isArray(attribution) || attribution.length > 1) {
    throw new Error("Attribution citoyenne indisponible");
  }
  if (attribution.length) {
    const row = attribution[0];
    if (
      row.instance_id !== instanceId ||
      !row.membership_ref ||
      !row.subject_ref ||
      !row.declared_name ||
      row.attribution_basis !== "authenticated_account_self_declaration"
    ) {
      throw new Error("Attribution citoyenne incohérente");
    }
    return {
      status: "registered",
      instanceId,
      membershipRef: row.membership_ref,
      subjectRef: row.subject_ref,
      declaredName: row.declared_name,
      attributionBasis: row.attribution_basis,
    };
  }
  // An absent attribution is not proof of an absent membership: it may be
  // suspended, revoked or otherwise ineffective. Use the existing self RLS.
  const { data: membership, error: membershipError } = await client
    .from("civic_memberships")
    .select("status")
    .eq("instance_id", instanceId)
    .maybeSingle();
  if (membershipError) throw new Error("Participation citoyenne indisponible");
  return { status: membership ? "inactive" : "unregistered", instanceId };
}

export async function declareCivicProfile(client, instance, accountId, name) {
  const instanceId = situatedInstance(instance);
  const declaredName = name.trim();
  if (!declaredName || [...declaredName].length > 160 || /[@\p{Cc}]/u.test(declaredName)) {
    throw new Error("Indiquez un nom de participation valide (160 caractères maximum).");
  }
  const before = await readCivicProfile(client, instance, accountId);
  if (before.status === "registered") return before;
  if (before.status !== "unregistered") throw new Error("Participation non active.");
  await verifiedAccount(client, accountId);
  let error;
  try {
    ({ error } = await client.from("civic_memberships").insert({
      instance_id: instanceId,
      declared_name: declaredName,
    }));
  } catch (failure) {
    error = failure;
  }
  // A concurrent declaration or ambiguous response is resolved by reading
  // back the authoritative attribution, never by assuming the insert worked.
  const after = await readCivicProfile(client, instance, accountId);
  if (after.status === "registered") return after;
  if (error) throw new Error("La déclaration n’a pas été enregistrée.");
  throw new Error("Déclaration non confirmée.");
}

const TWIN_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function twinReference(row) {
  if (
    !TWIN_UUID.test(row?.personal_instance_id || "") ||
    typeof row.canonical_slug !== "string" ||
    !row.canonical_slug ||
    typeof row.twin_root_ref !== "string" ||
    !row.twin_root_ref
  ) {
    throw new Error("Référence du Jumeau Numérique incohérente.");
  }
  let canonicalUrl = null;
  try {
    const url = new URL(row.canonical_url);
    if (url.protocol === "https:" && !url.username && !url.password) canonicalUrl = url.href;
  } catch {
    // An enrolled Twin need not yet have a public URL.
  }
  return {
    personalInstanceId: row.personal_instance_id,
    canonicalSlug: row.canonical_slug,
    twinRootRef: row.twin_root_ref,
    canonicalUrl,
  };
}

async function twinLinkRpc(client, instanceId, action, personalInstanceId = null) {
  const { data, error } = await client.rpc("civic_personal_twin_link", {
    p_instance_id: instanceId,
    p_action: action,
    p_personal_instance_id: personalInstanceId,
  });
  if (error || !data || typeof data.status !== "string") {
    throw new Error("Association au Jumeau Numérique indisponible.");
  }
  return data;
}

export async function readCivicTwinLink(client, instance, accountId) {
  const instanceId = situatedInstance(instance);
  await verifiedAccount(client, accountId);
  const link = await twinLinkRpc(client, instanceId, "get");
  if (link.status === "verified") {
    if (
      link.verification_method !== "same_confirmed_auth_account" ||
      !TWIN_UUID.test(link.link_id || "")
    ) {
      throw new Error("Preuve d’association incohérente.");
    }
    return { status: "verified", twin: twinReference(link), candidates: [] };
  }
  if (link.status === "membership_required") {
    return { status: link.status, candidates: [] };
  }
  if (!["unlinked", "verification_required"].includes(link.status)) {
    throw new Error("État de l’association incohérent.");
  }
  const available = await twinLinkRpc(client, instanceId, "candidates");
  if (available.status === "membership_required") {
    return { status: available.status, candidates: [] };
  }
  if (available.status !== "candidates" || !Array.isArray(available.instances)) {
    throw new Error("Liste des Jumeaux Numériques indisponible.");
  }
  const candidates = available.instances.map(twinReference);
  if (new Set(candidates.map((twin) => twin.personalInstanceId)).size !== candidates.length) {
    throw new Error("Liste des Jumeaux Numériques incohérente.");
  }
  return { status: link.status, candidates };
}

export async function changeCivicTwinLink(client, instance, accountId, action, target = null) {
  const instanceId = situatedInstance(instance);
  if (
    !["associate", "revoke"].includes(action) ||
    (action === "associate" ? !TWIN_UUID.test(target || "") : target !== null)
  ) {
    throw new Error("Action d’association invalide.");
  }
  await verifiedAccount(client, accountId);
  let acknowledged = false;
  try {
    const response = await twinLinkRpc(client, instanceId, action, target);
    acknowledged = response.status === "unlinked" && action === "revoke";
  } catch {
    // Transport may have failed after the write; reconcile without repeating it.
  }
  const observed = await readCivicTwinLink(client, instance, accountId);
  if (
    (action === "associate" &&
      observed.status === "verified" &&
      observed.twin.personalInstanceId === target) ||
    (action === "revoke" &&
      (observed.status === "unlinked" ||
        (acknowledged && observed.status === "membership_required")))
  ) {
    return action === "revoke" ? { ...observed, revoked: true } : observed;
  }
  throw new Error("Modification de l’association non confirmée. Actualisez son état.");
}
