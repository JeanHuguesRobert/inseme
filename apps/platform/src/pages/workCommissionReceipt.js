const SHA = /^sha256:[a-f0-9]{64}$/;
const PACKET = /^pkt-mcp-[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
export function validateWorkCommissionReceipt(data, presentedHash) {
  if (data?.ok !== true || data.grants_authority !== false)
    throw Error(data?.error || "work_commission_unavailable");
  if (data.already_commissioned === true) {
    if (
      data.plan_hash !== presentedHash ||
      !SHA.test(data.commissioned_plan_hash || "") ||
      !PACKET.test(data.packet_ref || "") ||
      typeof data.status !== "string"
    )
      throw Error("work_commission_receipt_mismatch");
    return data;
  }
  if (!(data.funded === true || data.status === "completed"))
    throw Error(data.error || "work_commission_unavailable");
  if (data.funded === true && data.plan_hash !== presentedHash)
    throw Error("work_commission_receipt_mismatch");
  return data;
}
export const staleWorkPlan = (error) =>
  ["work_plan_superseded", "work_plan_hash_mismatch"].includes(error);
export function describeWorkCommissionError(error) {
  if (error === "work_plan_superseded")
    return "Ce plan a été remplacé ou retiré. Aucun nouveau travail n’a été commissionné par ce lien.";
  if (error === "work_plan_hash_mismatch")
    return "Ce lien ne correspond à aucun plan connu. Consultez les travaux COP existants avant de demander un nouveau lien.";
  return "Service de consentement indisponible ou demande refusée : " + error;
}
export const workStatusLabel = (status) =>
  ({
    completed: "Terminé",
    blocked: "Bloqué",
    failed: "Échec",
    cancelled: "Annulé",
    input_required: "En attente d’une entrée",
    in_progress: "En cours",
    created: "Créé",
    reconciliation_required: "Réconciliation nécessaire",
    cancel_requested: "Annulation demandée",
    unassessed: "Résultat non évalué",
    unknown: "État non vérifié",
  })[status] || status;
