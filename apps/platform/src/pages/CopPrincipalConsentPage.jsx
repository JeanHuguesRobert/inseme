/**
 * JHN COP consent display: Supabase-authenticated human interaction only.
 * Requires trusted same-origin canonical consent backend. No local override,
 * fake issuer, fallback approval, or effect execution on browser errors.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { nasaWorkLocation } from "../lib/jhnNavigation.js";
import AuthModal from "../components/common/AuthModal";
import { useSupabase } from "../contexts/SupabaseContext";
import "./CopPrincipalConsentPage.css";
import { shouldApplyOwnedClose } from "./ownedCloseConsent.js";
import AgentMailConsentPanel from "./AgentMailConsentPanel";
import {
  validateWorkCommissionReceipt,
  staleWorkPlan,
  describeWorkCommissionError,
  workStatusLabel,
} from "./workCommissionReceipt.js";
const UUID = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const SHA = /^sha256:[a-f0-9]{64}$/;
export default function CopPrincipalConsentPage() {
  const { challengeId } = useParams();
  const navigate = useNavigate();
  const repositoryCreating = challengeId === "repository";
  const creating = challengeId === "continuation" || repositoryCreating;
  // Owner-authenticated direct activation: no expiring challenge or
  // second confirmation. A deliberate POST is the Principal's one act.
  const nativeObservationDirect = challengeId === "native-observation";
  const nativeResourceDirect = challengeId === "native-resource" || nativeObservationDirect;
  const stepBudgetDirect = challengeId === "step-budget";
  const standingDirect = challengeId === "standing" || nativeResourceDirect || stepBudgetDirect;
  const workDirect = challengeId === "work-commission";
  const navigationPurposeDirect = challengeId === "navigation-purpose";
  const mailRoute = /^(agent-mail(?:-provision)?)(-status)?$/.exec(challengeId || "");
  const [searchParams] = useSearchParams();
  const nativeObservationVersion = searchParams.get("from") || "";
  const validNativeObservationPlan = /^v[1-9]\d*$/.test(nativeObservationVersion);
  const stepBudgetCeiling = Number(searchParams.get("steps"));
  const stepBudgetPlanHash = searchParams.get("plan") || "";
  const validStepBudgetPlan =
    /^[1-9][0-9]*$/.test(searchParams.get("steps") || "") &&
    Number.isSafeInteger(stepBudgetCeiling) &&
    SHA.test(stepBudgetPlanHash);
  const workPlanHash = searchParams.get("plan") || "";
  const navigationPurposePlanHash = searchParams.get("plan") || "";
  const validNavigationPurposePlan = SHA.test(navigationPurposePlanHash);
  const ownedCloseHash = searchParams.get("approve-owned-close") || "";
  const ownedCloseAttempted = useRef(null);
  const validWorkPlan = SHA.test(workPlanHash);
  const workAttempted = useRef(null);
  const { session, loading } = useSupabase();
  const [showAuth, setShowAuth] = useState(false);
  const [request, setRequest] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [receipt, setReceipt] = useState(null);
  const directAttempted = useRef(false);
  const consentAttempted = useRef(null);
  const token = session?.access_token;
  const ratification = request?.proposal?.kind === "cop.mandate-ratification.proposal/v1";
  const serviceMandate = request?.proposal?.kind === "cop.guide-service-mandate.proposal/v1";
  const consentComplete = request?.status === "consumed";
  const statusLabel =
    {
      pending: "En attente de votre décision",
      approved: "Approbation enregistrée",
      consumed: "Traitée — consentement consommé",
      refused: "Refusée",
      expired: "Expirée",
    }[request?.status] || request?.status;
  const validId = UUID.test(challengeId || "");
  const endpoint = `/api/cop/principal-consent/${encodeURIComponent(challengeId || "")}`;
  const load = useCallback(async () => {
    if (!token || !validId) return;
    try {
      const response = await fetch(endpoint, {
        headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || `HTTP ${response.status}`);
      if (data.schema !== "cogentia.cop_consent_challenge.v1" || !SHA.test(data.payload_hash || ""))
        throw Error("invalid_consent_response");
      setRequest(data);
      setError("");
    } catch (e) {
      setError(e.message || "consent_service_unavailable");
      setRequest(null);
    }
  }, [token, validId, endpoint]);
  useEffect(() => {
    load();
  }, [load]);
  async function createContinuationRequest() {
    if (!creating || !token || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        "/api/cop/principal-consent/" +
          (repositoryCreating ? "repository-request" : "continuation-request"),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: "{}",
          cache: "no-store",
        }
      );
      const data = await response.json().catch(() => ({}));
      if (!response.ok || data.ok !== true) throw Error(data.error || `HTTP ${response.status}`);
      if (data.already_authorized_in_scope === true) {
        setReceipt({ already_authorized: true });
        return;
      }
      if (!UUID.test(data.challenge_id || "")) throw Error("invalid_consent_response");
      navigate("/cop/consent/" + data.challenge_id, { replace: true });
    } catch (e) {
      setError(e.message || "consent_service_unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function approveNavigationPurpose() {
    if (!navigationPurposeDirect || !validNavigationPurposePlan || !token || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/cop/principal-consent/navigation-purpose-apply", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ plan_hash: navigationPurposePlanHash }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (
        !response.ok ||
        data.ok !== true ||
        !(data.already_authorized_in_scope === true || data.mandate_amendment_applied === true)
      )
        throw Error(data.error || `HTTP ${response.status}`);
      setReceipt(data);
    } catch (e) {
      setError(e.message || "navigation_purpose_consent_unavailable");
    } finally {
      setBusy(false);
    }
  }
  async function activateStanding() {
    if (
      !standingDirect ||
      !token ||
      busy ||
      (stepBudgetDirect && !validStepBudgetPlan) ||
      (nativeObservationDirect && !validNativeObservationPlan)
    )
      return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(
        "/api/cop/principal-consent/" +
          (stepBudgetDirect
            ? "step-budget-apply"
            : nativeResourceDirect
              ? "native-resource-apply"
              : "standing-apply"),
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: stepBudgetDirect
            ? JSON.stringify({ max_steps: stepBudgetCeiling, plan_hash: stepBudgetPlanHash })
            : nativeObservationDirect
              ? JSON.stringify({
                  accounting_mode: "observed-serial/v1",
                  expected_version: nativeObservationVersion,
                })
              : "{}",
          cache: "no-store",
        }
      );
      const data = await response.json().catch(() => ({}));
      if (
        !response.ok ||
        data.ok !== true ||
        !(data.already_authorized_in_scope === true || data.mandate_amendment_applied === true)
      )
        throw Error(data.error || `HTTP ${response.status}`);
      if (
        stepBudgetDirect &&
        (data.mandate_amendment_applied !== true ||
          data.budget?.limits?.max_steps !== stepBudgetCeiling ||
          !data.budget?.grant_event_id ||
          !Number.isSafeInteger(data.budget?.available?.max_steps))
      )
        throw Error("step_budget_grant_not_verified");
      setReceipt(data);
    } catch (e) {
      setError(e.message || "standing_activation_unavailable");
    } finally {
      setBusy(false);
    }
  }
  // The Principal already requested this exact mandate. Opening the stable
  // route is the one intentional act: after current Supabase authentication
  // the server applies the deterministic mandate and returns its receipt.
  // There is no approval button, temporary challenge or confirmation step.
  useEffect(() => {
    if (
      !standingDirect ||
      loading ||
      !token ||
      (stepBudgetDirect && !validStepBudgetPlan) ||
      (nativeObservationDirect && !validNativeObservationPlan)
    )
      return;
    const key = stepBudgetDirect
      ? stepBudgetPlanHash
      : nativeObservationDirect
        ? `native-observation:${nativeObservationVersion}`
        : challengeId;
    if (directAttempted.current === key) return;
    directAttempted.current = key;
    void activateStanding();
  }, [
    standingDirect,
    loading,
    token,
    challengeId,
    stepBudgetDirect,
    validStepBudgetPlan,
    stepBudgetPlanHash,
    nativeObservationDirect,
    nativeObservationVersion,
    validNativeObservationPlan,
  ]);
  async function commissionWork() {
    if (!workDirect || !validWorkPlan || !token || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/cop/principal-consent/work-commission", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ plan_hash: workPlanHash }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw Error(data.error || "work_commission_unavailable");
      setReceipt(validateWorkCommissionReceipt(data, workPlanHash));
    } catch (e) {
      setError(e.message || "work_commission_unavailable");
    } finally {
      setBusy(false);
    }
  }
  // The explicitly labelled link carries the exact already reviewed plan.
  // The session token stays in the browser-to-canonical-service request.
  useEffect(() => {
    if (
      !workDirect ||
      !validWorkPlan ||
      loading ||
      !token ||
      workAttempted.current === workPlanHash
    )
      return;
    workAttempted.current = workPlanHash;
    void commissionWork();
  }, [workDirect, validWorkPlan, workPlanHash, loading, token]);
  async function decide(decision, ownedClose = false) {
    if (!request || !token || busy || !validId) return;
    if (
      ownedClose
        ? !shouldApplyOwnedClose({
            challengeId,
            hash: ownedCloseHash,
            request,
            authenticated: !!token,
            busy,
          })
        : request.status !== "pending"
    )
      return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({
          payload_hash: request.payload_hash,
          decision,
          ...(ownedClose ? { intent: "owned-close" } : {}),
        }),
        cache: "no-store",
      });
      const data = await response.json().catch(() => ({}));
      const applied =
        data.grants_mandate_authority === true &&
        decision === "approve" &&
        (serviceMandate
          ? data.mandate_issued === true &&
            data.mandate_ref === request.proposal?.mandate_id &&
            data.mandate_version === request.proposal?.version
          : data.mandate_amendment_applied === true &&
            data.mandate_ref === request.proposal?.mandate_ref &&
            data.mandate_version === request.proposal?.new_version);
      const recordedOnly =
        data.grants_mandate_authority === false &&
        data.mandate_amendment_applied !== true &&
        data.mandate_issued !== true;
      if (
        !response.ok ||
        data.ok !== true ||
        data.decision !== decision ||
        (!recordedOnly && !applied)
      )
        throw Error(data.apply_error || data.error || "consent_not_confirmed");
      setReceipt(data);
      setRequest((r) => ({
        ...r,
        status: applied ? "consumed" : decision === "approve" ? "approved" : "refused",
      }));
    } catch (e) {
      setError(e.message || "consent_service_unavailable");
    } finally {
      setBusy(false);
    }
  }
  // The explicit link binds the exact proposal already requested by the owner.
  // Opening the authenticated route is the ordinary approval; refusal remains explicit.
  const ownedCloseReady = shouldApplyOwnedClose({
    challengeId,
    hash: ownedCloseHash,
    request,
    authenticated: !!token,
    busy,
  });
  useEffect(() => {
    const key = challengeId + ":" + ownedCloseHash;
    if (!ownedCloseReady || ownedCloseAttempted.current === key) return;
    ownedCloseAttempted.current = key;
    void decide("approve", true);
  }, [ownedCloseReady, challengeId, ownedCloseHash]);
  // The canonical authenticated consent page is itself the Principal's
  // approval gesture. Keep an explicit refusal path for the exceptional case.
  useEffect(() => {
    const eligible =
      validId &&
      !!token &&
      !loading &&
      !!request &&
      request.status === "pending" &&
      !standingDirect &&
      !workDirect &&
      !ownedCloseReady;
    if (!eligible || consentAttempted.current === challengeId) return;
    consentAttempted.current = challengeId;
    void decide("approve");
  }, [validId, token, loading, request, standingDirect, workDirect, ownedCloseReady, challengeId]);
  if (mailRoute) {
    return (
      <AgentMailConsentPanel key={challengeId} kind={mailRoute[1]} statusOnly={!!mailRoute[2]} />
    );
  }
  return (
    <main style={{ maxWidth: 720, margin: "2rem auto", padding: "1rem" }}>
      <h1>
        {workDirect
          ? "Commissionnement d’un travail COP"
          : standingDirect
            ? stepBudgetDirect
              ? "Extension du budget COP de John"
              : nativeObservationDirect
                ? "Comptabilité native après observation"
                : nativeResourceDirect
                  ? "Financement quotidien des ressources natives"
                  : "Mandat permanent JHN"
            : "Consentement COP — Principal JHN"}
      </h1>
      {!standingDirect && !workDirect ? (
        <p>
          Cette interface recueille votre décision dans votre session Supabase authentifiée. Pour
          une extension de mandat explicitement activable, la décision favorable peut aussi
          appliquer cet amendement canonique après vérification. Elle n’envoie aucun courrier et ne
          dispense pas des contrôles COP lors des actions futures.
        </p>
      ) : null}
      {workDirect ? (
        <section>
          <p>
            Commissionnement du travail exact préparé sur le serveur, dans le mandat et le budget
            existants de John. Aucun amendement de mandat, aucun acte administratif exécuté par
            cette page.
          </p>
          {!validWorkPlan ? <p role="alert">Empreinte du travail invalide.</p> : null}
          {validWorkPlan && !loading && !token ? (
            <button type="button" onClick={() => setShowAuth(true)}>
              Se connecter
            </button>
          ) : null}
          {validWorkPlan && token && !receipt && !error ? (
            <p role="status">Vérification et commissionnement en cours…</p>
          ) : null}
          {validWorkPlan && token && error && !staleWorkPlan(error) ? (
            <button type="button" disabled={busy} onClick={commissionWork}>
              Réessayer
            </button>
          ) : null}
          {receipt?.already_commissioned || receipt?.funded || receipt?.status === "completed" ? (
            <div role="status">
              <p>
                <strong>
                  {receipt.already_commissioned
                    ? "Travail déjà commissionné — aucune nouvelle allocation."
                    : receipt.funded
                      ? "Travail commissionné et financé."
                      : "Ce travail a déjà été traité."}
                </strong>
              </p>
              <dl>
                <dt>Paquet</dt>
                <dd>{receipt.packet_ref}</dd>
                {receipt.already_commissioned ? (
                  <>
                    <dt>État</dt>
                    <dd>{workStatusLabel(receipt.status)}</dd>
                  </>
                ) : null}
                <dt>Allocation</dt>
                <dd>
                  {receipt.allocation?.max_steps != null
                    ? receipt.allocation.max_steps + " Steps"
                    : "Non vérifiée"}
                </dd>
                {receipt.budget?.consumed_steps != null ? (
                  <>
                    <dt>Consommés</dt>
                    <dd>{receipt.budget.consumed_steps} Steps</dd>
                  </>
                ) : null}
                {receipt.budget?.returned_steps != null ? (
                  <>
                    <dt>Restitués</dt>
                    <dd>{receipt.budget.returned_steps} Steps</dd>
                  </>
                ) : null}
                <dt>Empreinte du lien</dt>
                <dd>
                  <code style={{ overflowWrap: "anywhere" }}>{workPlanHash}</code>
                </dd>
                {receipt.commissioned_plan_hash &&
                receipt.commissioned_plan_hash !== workPlanHash ? (
                  <>
                    <dt>Empreinte commissionnée</dt>
                    <dd>
                      <code style={{ overflowWrap: "anywhere" }}>
                        {receipt.commissioned_plan_hash}
                      </code>
                    </dd>
                  </>
                ) : null}
              </dl>
              {nasaWorkLocation(receipt.packet_ref) ? (
                <Link to={nasaWorkLocation(receipt.packet_ref)}>
                  Observer ce travail dans La Nasa
                </Link>
              ) : null}
            </div>
          ) : null}
        </section>
      ) : null}
      {navigationPurposeDirect ? (
        <section>
          <h2>Navigation ordinaire de John</h2>
          <p>
            Finalité : consulter des documents web. Domaine : le navigateur hébergé JHN
            (fracta2-hosted). John pourra ouvrir un onglet vers une URL HTTPS explicite. Ce mandat
            ne permet ni saisie, ni clic, ni fermeture d'onglet, ni envoi, publication ou engagement
            envers un tiers. Budget, validité et autres dispositions du mandat inchangés.
          </p>
          {!validNavigationPurposePlan ? (
            <p role="alert">Empreinte du plan invalide. Aucun mandat modifié.</p>
          ) : !loading && !token ? (
            <button type="button" onClick={() => setShowAuth(true)}>
              Se connecter
            </button>
          ) : token && !receipt ? (
            <button type="button" disabled={busy} onClick={approveNavigationPurpose}>
              {busy ? "Vérification…" : "Ratifier cette finalité"}
            </button>
          ) : null}
          {receipt?.already_authorized_in_scope || receipt?.mandate_amendment_applied ? (
            <p role="status">
              Finalité ratifiée — mandat {receipt.mandate_version}.
              {receipt.approval_evidence_ref ? " Reçu COP : " + receipt.approval_evidence_ref : ""}
            </p>
          ) : null}
        </section>
      ) : null}
      {standingDirect ? (
        <section>
          {stepBudgetDirect ? (
            validStepBudgetPlan ? (
              <p>
                Extension du plafond cumulé à {stepBudgetCeiling.toLocaleString("fr-FR")} Steps,
                avec conservation des consommations et des réservations. Votre session Supabase
                identifie le Principal. Aucun droit supplémentaire ni quota natif supplémentaire.
              </p>
            ) : (
              <p role="alert">Empreinte ou montant du plan invalide. Aucun budget modifié.</p>
            )
          ) : nativeObservationDirect ? (
            validNativeObservationPlan ? (
              <p>
                Amendement du mandat {nativeObservationVersion} : engagement durable exclusif et
                comptabilisation du coût réel des travaux directs Cloudflare Free, sans réservation
                quantitative prévisionnelle. Le quota de 10 000 Neurons par jour UTC, zéro USD, les
                données publiques, les allocations explicites et l'admission COP restent inchangés.
                Le nouveau mode s'applique au prochain grant quotidien, sans réinitialiser celui du
                jour.
              </p>
            ) : (
              <p role="alert">Version du mandat absente ou invalide. Aucun amendement effectué.</p>
            )
          ) : nativeResourceDirect ? (
            <p>
              Ratification de la politique permanente Cloudflare Free : 10 000 Neurons par jour UTC,
              partagés entre Judgment et Embeddings, sans dépense monétaire ni nouvelle capacité.
              Votre session Supabase identifie le Principal. Aucun crédit n'est créé par cette page.
            </p>
          ) : (
            <p>
              Activation du mandat permanent JHN et de son amendement préparé par le serveur. Votre
              session Supabase identifie le Principal. Aucun challenge, lien d'expiration ou
              deuxième approbation n'est nécessaire.
            </p>
          )}
          {!loading && !token ? (
            <div role="status">
              <p>
                <strong>Supabase : non connecté. Aucun mandat n'a été validé.</strong>
              </p>
              <button type="button" onClick={() => setShowAuth(true)}>
                Se connecter
              </button>
            </div>
          ) : null}
          {!!token &&
          !receipt &&
          !error &&
          (!stepBudgetDirect || validStepBudgetPlan) &&
          (!nativeObservationDirect || validNativeObservationPlan) ? (
            <p role="status">
              {busy ? "Activation du mandat en cours…" : "Vérification de votre session Supabase…"}
            </p>
          ) : null}
          {!!token && error ? (
            <p role="alert">
              Session Supabase non reconnue ou opération indisponible : le mandat n'a pas été
              validé. {nativeResourceDirect || stepBudgetDirect ? error : ""}
              <button type="button" disabled={busy} onClick={activateStanding}>
                Réessayer
              </button>
            </p>
          ) : null}
          {receipt?.already_authorized_in_scope || receipt?.mandate_amendment_applied ? (
            <div role="status">
              <p>
                <strong>Supabase : connexion vérifiée. Mandat validé.</strong>
              </p>
              <dl>
                <dt>Mandat</dt>
                <dd>{receipt.mandate_ref}</dd>
                <dt>Version active</dt>
                <dd>{receipt.mandate_version}</dd>
                <dt>Exécution autorisée</dt>
                <dd>
                  {stepBudgetDirect
                    ? "Droits existants inchangés ; budget étendu et grant vérifié."
                    : nativeResourceDirect
                      ? "Politique native ratifiée ; financement et admission restent soumis à COP."
                      : "Mode normal sur Fracta2 et le ThinkPad, selon le mandat COP."}
                  {receipt.mandate_version === "v8"
                    ? " Périmètre administratif super sur Fracta2 ratifié ; chaque acte reste soumis à son admission COP."
                    : " "}
                </dd>
                {stepBudgetDirect && receipt.budget ? (
                  <>
                    <dt>Plafond cumulé</dt>
                    <dd>{receipt.budget.limits.max_steps} Steps</dd>
                    <dt>Disponibles</dt>
                    <dd>{receipt.budget.available.max_steps} Steps</dd>
                    <dt>Réservés</dt>
                    <dd>{receipt.budget.reserved.max_steps} Steps</dd>
                    <dt>Consommés</dt>
                    <dd>{receipt.budget.settled.max_steps} Steps</dd>
                    <dt>Reçu du grant</dt>
                    <dd>{receipt.budget.grant_event_id}</dd>
                  </>
                ) : null}
                <dt>Traçabilité</dt>
                <dd>{receipt.approval_evidence_ref || "Déjà enregistré dans COP"}</dd>
              </dl>
            </div>
          ) : null}
        </section>
      ) : null}
      {creating ? (
        <section>
          {repositoryCreating ? (
            <p>
              Étendre le mandat permanent de John aux opérations Git et GitHub, pour les dépôts
              accessibles avec les identifiants délégués. GitHub contrôle les permissions. Les
              interdictions et le budget COP existants sont conservés.
            </p>
          ) : (
            <p>
              Ajouter uniquement la capacité <code>continuation.resolve</code> au mandat de John,
              sans modifier les interdictions ni le budget. La demande et la décision sont vérifiées
              avec votre session Supabase JHN.
            </p>
          )}
          {!loading && !token ? (
            <button type="button" onClick={() => setShowAuth(true)}>
              Connexion
            </button>
          ) : null}
          {token ? (
            <button type="button" disabled={busy} onClick={createContinuationRequest}>
              {busy ? "Création…" : "Créer la demande de consentement"}
            </button>
          ) : null}
          {receipt?.already_authorized ? (
            <p role="status">Cette capacité figure déjà dans le mandat.</p>
          ) : null}
        </section>
      ) : null}
      {!creating && !standingDirect && !workDirect && !navigationPurposeDirect && !validId ? (
        <p role="alert">Référence de demande invalide.</p>
      ) : null}
      {!creating &&
      !standingDirect &&
      !workDirect &&
      !navigationPurposeDirect &&
      !loading &&
      !token ? (
        <>
          <p>Connectez-vous avec votre compte Supabase JHN pour consulter la proposition.</p>
          <button type="button" onClick={() => setShowAuth(true)}>
            Connexion
          </button>
        </>
      ) : null}
      {showAuth ? (
        <AuthModal
          onClose={() => setShowAuth(false)}
          onSuccess={() => {
            setShowAuth(false);
            load();
          }}
        />
      ) : null}
      {error ? (
        <p role="alert">
          {workDirect
            ? describeWorkCommissionError(error)
            : "Service de consentement indisponible ou demande refusée : " + error}
        </p>
      ) : null}
      {request ? (
        <section
          aria-label="Proposition COP"
          style={{ border: "1px solid #888", borderRadius: 8, padding: "1rem", marginTop: "1rem" }}
        >
          {ratification ? (
            <p style={{ fontWeight: 600 }}>
              Ratification d'un mandat existant : aucun nouveau pouvoir, aucune modification de
              version et aucun budget supplémentaire.
            </p>
          ) : null}
          <dl>
            <dt>Mandat</dt>
            <dd>{serviceMandate ? request.proposal?.mandate_id : request.proposal?.mandate_ref}</dd>
            <dt>Version</dt>
            <dd>
              {ratification || serviceMandate
                ? request.proposal?.version
                : `${request.proposal?.previous_version} → ${request.proposal?.new_version}`}
            </dd>
            <dt>Motif</dt>
            <dd>
              {serviceMandate
                ? "Synthèse du Guide public sous mandat COP"
                : request.proposal?.reason}
            </dd>
            {serviceMandate ? (
              <>
                <dt>Validité du mandat</dt>
                <dd>
                  {request.proposal.valid_from} — {request.proposal.valid_until}
                </dd>
                <dt>Politique du service</dt>
                <dd>
                  <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                    {JSON.stringify(request.proposal.scope.service_policy, null, 2)}
                  </pre>
                </dd>
                <dt>Allocation native</dt>
                <dd>
                  <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
                    {JSON.stringify(request.proposal.scope.native_allocation, null, 2)}
                  </pre>
                </dd>
                <dt>Financement</dt>
                <dd>
                  {request.proposal.funding.mandate_ref} — {request.proposal.funding.version}
                </dd>
              </>
            ) : null}
            <dt>
              {ratification ? "Actions actuellement autorisées" : "Actions autorisées proposées"}
            </dt>
            <dd>{(request.proposal?.scope?.allowed_actions || []).join(", ") || "Aucune"}</dd>
            <dt>Actions interdites</dt>
            <dd>
              {(request.proposal?.scope?.forbidden_actions || []).join(", ") || "Non précisées"}
            </dd>
            {request.proposal?.scope?.repository_policy ? (
              <>
                <dt>Périmètre des dépôts</dt>
                <dd>
                  {request.proposal.scope.repository_policy.provider === "github"
                    ? "GitHub — dépôts accessibles avec les identifiants délégués"
                    : `${request.proposal.scope.repository_policy.account || "Périmètre"} — ${request.proposal.scope.repository_policy.selection}`}{" "}
                  ; dépôts futurs :{" "}
                  {request.proposal.scope.repository_policy.include_future ? "inclus" : "exclus"} ;
                  cible de l'opération :{" "}
                  {request.proposal.scope.repository_policy.require_verified_target
                    ? "vérifiée"
                    : "non précisée"}{" "}
                  ; permissions :{" "}
                  {request.proposal.scope.repository_policy.ownership_check === "provider_enforced"
                    ? "contrôlées par GitHub"
                    : "selon politique du mandat"}
                </dd>
              </>
            ) : null}
            <dt>Expiration</dt>
            <dd>{request.expires_at}</dd>
            <dt>Empreinte</dt>
            <dd style={{ overflowWrap: "anywhere" }}>
              <code>{request.payload_hash}</code>
            </dd>
            <dt>État</dt>
            <dd>
              {statusLabel} <small>(COP : {request.status})</small>
            </dd>
          </dl>
          {request.status === "pending" &&
          !SHA.test(ownedCloseHash) &&
          !standingDirect &&
          !workDirect ? (
            <section className="cop-consent-decision" aria-label="Décision sur le mandat">
              <h2>Consentement par ouverture</h2>
              <p>
                Votre ouverture de cette page authentifiée constitue l’approbation de cette
                proposition exacte. L’application est automatique ; vous pouvez encore exprimer un
                refus si le traitement n’est pas terminé.
              </p>
              <div className="cop-consent-decision-actions">
                <button
                  className="cop-consent-action cop-consent-action-refuse"
                  disabled={busy}
                  type="button"
                  onClick={() => decide("refuse")}
                >
                  Désapprouver
                </button>
              </div>
            </section>
          ) : null}
          {SHA.test(ownedCloseHash) && ["pending", "approved"].includes(request.status) ? (
            <section aria-label="Application du consentement exact">
              <p role="status">
                {busy
                  ? "Enregistrement du consentement…"
                  : "Application du consentement exact de fermeture des onglets."}
              </p>
              {error && ownedCloseReady ? (
                <button type="button" onClick={() => decide("approve", true)}>
                  Réessayer l’application
                </button>
              ) : null}
            </section>
          ) : null}
          {consentComplete ? (
            <section
              className="cop-consent-resolved"
              role="status"
              aria-label="Consentement déjà traité"
            >
              <h2>Consentement déjà traité</h2>
              <p>
                Cette demande a déjà été approuvée et consommée. Elle n’appelle aucune nouvelle
                décision. Pour modifier les autorisations, il faut une nouvelle proposition de
                mandat.
              </p>
            </section>
          ) : null}
          {request.status === "approved" && !SHA.test(ownedCloseHash) ? (
            <p className="cop-consent-resolved" role="status">
              Approbation enregistrée. L’application éventuelle de l’amendement doit être confirmée
              séparément ; aucune nouvelle décision n’est attendue sur cette demande.
            </p>
          ) : null}
          {request.status === "refused" ? (
            <p className="cop-consent-resolved" role="status">
              Demande refusée : aucune décision supplémentaire n’est attendue.
            </p>
          ) : null}
          {request.status === "expired" ? (
            <p className="cop-consent-resolved" role="status">
              Demande expirée : aucune décision n’est possible sur cette proposition.
            </p>
          ) : null}
          {receipt ? (
            <p role="status">
              {receipt.mandate_issued === true
                ? `Mandat ${receipt.mandate_ref} émis en ${receipt.mandate_version}. Aucun nouvel appel IA ni crédit budgétaire par cette décision.`
                : receipt.mandate_amendment_applied === true
                  ? `Décision favorable authentifiée, amendement du mandat ${receipt.mandate_ref} appliqué en ${receipt.mandate_version}. Aucun courrier envoyé par cette approbation.`
                  : `Décision ${receipt.decision === "approve" ? "favorable" : "défavorable"} enregistrée, reçu ${receipt.confirmation_event_id}. Aucun amendement de mandat appliqué par cette décision.`}
            </p>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
