// The existing instance and Auth session supply scope and actor. The RPC
// independently resolves situated attribution and project membership.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const messages = {
  situated_membership_required:
    "Déclarez votre participation sur cette instance depuis votre profil.",
  project_membership_required: "Vous devez être membre de ce projet pour créer une tâche.",
  parent_unavailable: "Le projet ou la mission associée est introuvable.",
  creation_conflict:
    "Cette référence correspond déjà à une création différente. Consultez l’objet avant de recommencer.",
  invalid_task_state: "Le statut ou la priorité ne correspond pas au projet.",
  invalid_creation_values: "Les valeurs du formulaire sont incorrectes.",
  title_required: "Le titre est requis.",
};

export async function createSituatedTaskObject({
  instance,
  session,
  kind,
  id,
  parentId = null,
  data,
  fetcher = fetch,
}) {
  if (
    !uuid.test(instance?.instanceId || "") ||
    !uuid.test(id || "") ||
    !["mission", "task_project", "task"].includes(kind)
  )
    throw new Error("Instance ou référence de création indisponible.");
  if (
    !session?.access_token ||
    !session.user?.id ||
    session.user.is_anonymous ||
    session.user.email?.toLowerCase() === "anonymous@lepp.com"
  )
    throw new Error("Connectez-vous avec votre compte personnel.");
  const url = new URL("/rest/v1/rpc/civic_tasks_create", instance.supabaseUrl);
  const response = await fetcher(url, {
    method: "POST",
    headers: {
      apikey: instance.supabaseAnonKey,
      Authorization: "Bearer " + session.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      p_instance_id: instance.instanceId,
      p_id: id,
      p_kind: kind,
      p_parent_id: parentId,
      p_data: data,
    }),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      messages[result?.message] || "Création non confirmée. Réessayez avec les mêmes données."
    );
  if (
    result?.id !== id ||
    result.instance_id !== instance.instanceId ||
    result.kind !== kind ||
    result.status !== "created"
  )
    throw new Error("Reçu de création non confirmé. Réessayez avec les mêmes données.");
  return result;
}
