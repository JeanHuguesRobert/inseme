const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export async function createSituatedProposal({ instance, session, id, data, fetcher = fetch }) {
  if (!uuid.test(instance?.instanceId || "") || !uuid.test(id || ""))
    throw new Error("Instance indisponible.");
  if (
    !session?.access_token ||
    !session.user?.id ||
    session.user.is_anonymous ||
    session.user.email?.toLowerCase() === "anonymous@lepp.com"
  )
    throw new Error(
      "Connectez-vous avec votre compte personnel et déclarez votre participation depuis votre profil."
    );
  const response = await fetcher(
    new URL("/rest/v1/rpc/civic_kudocracy_create_proposal", instance.supabaseUrl),
    {
      method: "POST",
      headers: {
        apikey: instance.supabaseAnonKey,
        Authorization: "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ p_instance: instance.instanceId, p_id: id, p_data: data }),
    }
  );
  const result = await response.json();
  if (!response.ok) {
    if (result?.message === "situated_membership_required")
      throw new Error("Déclarez votre participation sur cette instance depuis votre profil.");
    if (result?.message === "creation_conflict")
      throw new Error(
        "Cette référence correspond à une proposition différente. Consultez la proposition avant de recommencer."
      );
    throw new Error("Création non confirmée. Réessayez avec les mêmes données.");
  }
  if (
    result?.id !== id ||
    result.instance_id !== instance.instanceId ||
    result.status !== "created" ||
    !uuid.test(result.event_id || "") ||
    !/^sha256:[a-f0-9]{64}$/.test(result.version_ref || "")
  )
    throw new Error("Reçu COP non confirmé. Réessayez avec les mêmes données.");
  return result;
}
