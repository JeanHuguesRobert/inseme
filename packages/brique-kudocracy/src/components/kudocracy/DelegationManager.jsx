import React, { useState, useEffect } from "react";
import { getSupabase, getInstance } from "@inseme/cop-host";

export default function DelegationManager({ user }) {
  const instanceId = getInstance()?.instanceId;
  const [observation, setObservation] = useState(null);
  const scope = JSON.stringify([instanceId, user?.id]);
  const delegations = observation?.scope === scope ? observation.rows : null;
  const [readError, setReadError] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setObservation(null);
    setReadError(null);
    const load = async () => {
      try {
        const rows = await readDelegations();
        if (!cancelled) setObservation({ scope, rows });
      } catch (error) {
        console.error("Délégations non disponibles:", error);
        if (!cancelled) setReadError(scope);
      }
    };
    load();
    // There is no situated public candidate directory yet. Never enumerate
    // private account profiles to manufacture one.
    return () => {
      cancelled = true;
    };
  }, [scope]);

  const readDelegations = async () => {
    if (!instanceId || !user?.id) throw new Error("Contexte de délégation absent");
    const { data, error } = await getSupabase()
      .from("delegations")
      .select("id,instance_id,delegator_id,tag_id,status,tag:tags(name)")
      .eq("instance_id", instanceId)
      .eq("delegator_id", user.id)
      .eq("status", "active");
    if (error) throw error;
    if (!Array.isArray(data)) throw new Error("Délégations non confirmées");
    return data;
  };

  const loadDelegations = async () => {
    setObservation(null);
    setReadError(null);
    try {
      setObservation({ scope, rows: await readDelegations() });
    } catch (error) {
      console.error("Délégations non disponibles:", error);
      setReadError(scope);
      throw error;
    }
  };

  const handleDeleteDelegation = async (delegationId) => {
    if (
      !delegations?.some((d) => d.id === delegationId) ||
      !confirm("Supprimer cette délégation ?")
    )
      return;
    setLoading(true);

    try {
      const { data, error } = await getSupabase()
        .from("delegations")
        .delete()
        .eq("id", delegationId)
        .eq("instance_id", instanceId)
        .eq("delegator_id", user.id)
        .select("id,instance_id,delegator_id")
        .single();
      if (error) throw error;
      if (
        data?.id !== delegationId ||
        data.instance_id !== instanceId ||
        data.delegator_id !== user.id
      )
        throw new Error("Suppression non confirmée");
      await loadDelegations();
    } catch (error) {
      console.error("Erreur lors de la suppression:", error);
      alert("Suppression de la délégation non confirmée");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="   shadow-md p-6">
        <h2 className="text-2xl font-bold text-gray-50 mb-4">Vos délégations</h2>

        <div className="bg-blue-50 border border-blue-200 p-4 mb-6">
          <p className="text-sm text-blue-800">
            Déléguez votre pouvoir de vote sur des sujets spécifiques. Le décompte effectif des
            délégations reste à qualifier.
          </p>
        </div>

        {delegations === null ? (
          <p role="status">
            {readError === scope ? "Délégations non disponibles." : "Chargement des délégations…"}
          </p>
        ) : delegations.length > 0 ? (
          <div className="space-y-3 mb-6">
            {delegations.map((delegation) => (
              <div
                key={delegation.id}
                className="flex justify-between items-center p-4 border border-gray-200"
              >
                <div>
                  <p className="font-semibold text-gray-50">
                    {delegation.tag?.name || "Sujet non disponible"}
                  </p>
                  <p className="text-sm text-gray-300">Identité du délégué non disponible</p>
                </div>
                <button
                  disabled={loading}
                  onClick={() => handleDeleteDelegation(delegation.id)}
                  className="px-3 py-1 bg-red-100 text-red-700 hover:bg-red-200 font-semibold text-sm"
                >
                  Supprimer
                </button>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-center py-8 text-gray-400">Aucune délégation active</div>
        )}
      </div>

      <div className="shadow-md p-6">
        <h3 className="text-xl font-bold text-gray-50 mb-4">Créer une nouvelle délégation</h3>
        <p role="status">Annuaire des délégués de cette instance non disponible.</p>
      </div>
    </div>
  );
}
