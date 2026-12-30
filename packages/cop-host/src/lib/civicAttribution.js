// Shared situated attribution (#30). Keep the original human bearer and verified origin.
const validText = (value) => typeof value === "string" && value.trim().length > 0;
function assertBinding(host, binding) {
  if (
    !validText(binding?.instanceId) ||
    binding.metadata?.canonical_url !== "https://" + host ||
    (binding.metadata?.instance_id && binding.metadata.instance_id !== binding.instanceId) ||
    !validText(binding.metadata?.subject_ref) ||
    binding.metadata?.deployment_kind !== "civic" ||
    binding.metadata?.application_profile !== "civic-platform"
  )
    throw new Error("Civic instance binding unavailable");
  return binding.instanceId;
}
// Use the original human bearer token, not a service-role identity.
// The existing RPC enforces active membership, non-delegated non-anonymous
// account, and the instance from the verified server-side origin.
export async function readCivicAttribution({ host, binding, bearer, fetcher = fetch }) {
  const instanceId = assertBinding(host, binding);
  if (!validText(bearer)) throw new Error("Personal session required");
  const response = await fetcher(
    new URL("/rest/v1/rpc/civic_contribution_attribution", binding.supabaseUrl),
    {
      method: "POST",
      headers: {
        apikey: binding.supabaseAnonKey,
        Authorization: "Bearer " + bearer,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_instance_id: instanceId }),
      signal: AbortSignal.timeout(8000),
    }
  );
  if (!response.ok) throw new Error("Civic attribution unavailable");
  const rows = await response.json();
  const a = Array.isArray(rows) && rows.length === 1 && rows[0];
  if (
    !a ||
    a.instance_id !== instanceId ||
    !validText(a.membership_ref) ||
    !validText(a.subject_ref) ||
    !validText(a.declared_name) ||
    a.attribution_basis !== "authenticated_account_self_declaration"
  ) {
    throw new Error("Active situated membership required");
  }
  // Snapshot only the published RPC contract, not account id, email or JWT.
  return {
    instance_id: instanceId,
    membership_ref: a.membership_ref,
    subject_ref: a.subject_ref,
    declared_name: a.declared_name,
    subject_kind: a.subject_kind,
    attribution_basis: a.attribution_basis,
  };
}
