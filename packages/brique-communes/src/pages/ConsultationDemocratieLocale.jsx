// src/pages/consultations/ConsultationDemocratieLocale.jsx
// Consultation nationale fédérée : Baromètre de la démocratie locale
// Les réponses restent dans l’instance qui héberge le questionnaire.

import { useState, useEffect, useCallback } from "react";
import {
  ConsultationLayout,
  PieChartSection,
  BarChartSection,
  ScoreSection,
  ShareCallToAction,
  ShareButton,
} from "@inseme/brique-kudocracy";
import { getDynamicConfig } from "@inseme/cop-host";
import {
  getConsultationBySlug,
  submitConsultationResponse,
  getConsultationStats,
  getFederatedConsultationStats,
  validateResponses,
  getOwnConsultationResponse,
  personalConsultationBearer,
  isConsultationOpen,
  saveDraft,
  loadDraft,
  clearDraft,
  formatDraftDate,
} from "../lib/Communesconsultations.js";

const CONSULTATION_SLUG = "democratie-locale-2024";

export default function ConsultationQuestionnaire({ slug = CONSULTATION_SLUG, session = null }) {
  const config = getDynamicConfig();
  const { communityName } = config;

  // État du formulaire
  const historical = slug === CONSULTATION_SLUG;
  const [formData, setFormData] = useState(() =>
    historical
      ? {
          // Connaissance
          connaissanceEnjeuxLocaux: "",
          participationConseil: "",
          suiviDeliberations: "",
          // Transparence
          satisfactionTransparence: 3,
          accesInformation: "",
          qualiteCommunication: "",
          // Participation
          satisfactionDemocratie: 3,
          sentimentEcoute: "",
          opportunitesParticipation: "",
          favorableReferendum: "",
          // Numérique
          usageSiteWeb: "",
          demarchesEnLigne: "",
          ouvertureOpenData: "",
          // Profil
          tailleCommune: "",
          age: "",
          dureeHabitation: "",
        }
      : {}
  );

  const [consultation, setConsultation] = useState(null);
  const [localStats, setLocalStats] = useState(null);
  const [federation, setFederation] = useState({ status: "loading" });
  const [submitted, setSubmitted] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [error, setError] = useState("");
  const [validationErrors, setValidationErrors] = useState([]);
  const [alreadyResponded, setAlreadyResponded] = useState(false);
  const [draftInfo, setDraftInfo] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);

  const qualified = consultation?.participation === "qualified";
  const qualificationSupported =
    consultation?.schema?.qualification === "active_situated_membership";
  const bearer = personalConsultationBearer(session);
  const personal = Boolean(bearer);
  const canParticipate = !qualified || (qualificationSupported && personal);
  const draftKey = qualified ? (personal ? slug + ":" + session.user.id : null) : slug;

  // Charger la consultation
  useEffect(() => {
    async function load() {
      try {
        const data = await getConsultationBySlug(slug);
        setConsultation(data);
        if (!data) setError("Cette consultation n’est pas publiée dans cette instance.");
      } catch {
        setError("Cette consultation est temporairement indisponible.");
      }
    }
    load();
  }, [slug]);

  // Charger le brouillon
  useEffect(() => {
    if (!consultation?.id || !draftKey) return;
    const draft = loadDraft(draftKey);
    if (draft && !alreadyResponded) {
      setFormData((prev) => ({ ...prev, ...draft.responses }));
      setDraftInfo(draft);
      setDraftRestored(true);
      setTimeout(() => setDraftRestored(false), 5000);
    }
  }, [consultation?.id, draftKey, alreadyResponded]);

  // Sauvegarde auto du brouillon
  const saveDraftDebounced = useCallback(() => {
    if (consultation?.id && draftKey && !alreadyResponded && !submitted) {
      const saved = saveDraft(draftKey, formData);
      if (saved) {
        setDraftInfo({ savedAt: new Date().toISOString() });
      }
    }
  }, [formData, alreadyResponded, submitted, consultation?.id, draftKey]);

  useEffect(() => {
    const timer = setTimeout(saveDraftDebounced, 2000);
    return () => clearTimeout(timer);
  }, [formData, saveDraftDebounced]);

  // Vérifier si déjà répondu
  useEffect(() => {
    async function check() {
      if (!consultation?.id) return;
      try {
        const own = await getOwnConsultationResponse(
          consultation.id,
          qualified && personal ? { bearer } : {}
        );
        setAlreadyResponded(!!own);
        if (own) setFormData((prev) => ({ ...prev, ...own.responses }));
      } catch {
        setError("Impossible de vérifier votre réponse précédente.");
      }
    }
    check();
  }, [consultation?.id, qualified, personal, bearer]);

  // Charger les statistiques
  useEffect(() => {
    async function loadStats() {
      if (!consultation?.id) return;

      try {
        setLocalStats(await getConsultationStats(consultation.id));
      } catch {
        setLocalStats(null);
      }
    }
    loadStats();
  }, [consultation?.id, submitted]);

  // The host returns only explicitly shared aggregates, not raw responses.
  const refreshFederation = useCallback(async () => {
    if (!consultation?.id) return;
    try {
      const data = await getFederatedConsultationStats(consultation.id);
      setFederation(data ? { status: "available", data } : { status: "not_configured" });
    } catch {
      setFederation({ status: "unavailable" });
    }
  }, [consultation?.id]);
  useEffect(() => {
    refreshFederation();
  }, [refreshFederation, submitted]);

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    const questions = consultation?.schema?.sections.flatMap((section) => section.questions) || [];
    const q = questions.find((q) => q.id === name);
    setFormData((prev) => {
      const next = {
        ...prev,
        [name]:
          type === "checkbox"
            ? Array.isArray(q?.options)
              ? checked
                ? [...new Set([...(prev[name] || []), value])]
                : (prev[name] || []).filter((v) => v !== value)
              : checked
            : value,
      };
      for (const field of questions)
        if (field.conditionalOn === name && !next[name]) delete next[field.id];
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!isConsultationOpen(consultation) || !canParticipate) {
      setError("Cette consultation ne reçoit pas de réponses actuellement.");
      return;
    }
    if (alreadyResponded) {
      setError("Vous avez déjà participé à cette consultation.");
      return;
    }

    // Validation
    if (consultation?.schema) {
      const { valid, errors } = validateResponses(formData, consultation.schema);
      setValidationErrors(errors);
      if (!valid) {
        setError(`Veuillez corriger les ${errors.length} erreur(s) dans le formulaire.`);
        return;
      }
    }

    setFormLoading(true);
    setError("");
    setValidationErrors([]);

    try {
      const result = await submitConsultationResponse(
        consultation.id,
        formData,
        qualified ? { bearer } : {}
      );

      if (!result.success) {
        if (result.error === "duplicate") {
          setError("Vous avez déjà participé à cette consultation.");
          setAlreadyResponded(true);
        } else {
          if (result.error === "situated_membership_required") {
            setError(
              "Une participation déclarée active sur cette instance est requise. Consultez votre profil citoyen."
            );
            setFormLoading(false);
            return;
          }
          throw new Error(result.error || "Erreur lors de l'envoi");
        }
        setFormLoading(false);
        return;
      }

      // Succès
      if (draftKey) clearDraft(draftKey);
      setDraftInfo(null);
      setSubmitted(true);
      setAlreadyResponded(true);

      setTimeout(async () => {
        // Recharger les stats
        try {
          setLocalStats(await getConsultationStats(consultation.id));
        } catch {
          setLocalStats(null);
        }

        setSubmitted(false);
        setFormLoading(false);
      }, 2000);
    } catch (err) {
      console.error("Erreur soumission:", err);
      setError("Erreur lors de l'envoi. Veuillez réessayer.");
      setFormLoading(false);
    }
  };

  // Rendu des questions par section
  const renderQuestion = (q) => {
    if (q.conditionalOn && !formData[q.conditionalOn]) return null;
    const value = formData[q.id];
    const fieldError = validationErrors.find((e) => e.field === q.id);

    if (q.type === "radio") {
      return (
        <div key={q.id} className={`question-group ${fieldError ? "field-invalid" : ""}`}>
          <label className="form-label">{q.label}</label>
          <div className="choice-group">
            {q.options.map((opt) => (
              <label key={opt} className="choice-label">
                <input
                  type="radio"
                  name={q.id}
                  value={opt}
                  checked={value === opt}
                  onChange={handleInputChange}
                  disabled={alreadyResponded}
                />
                {opt}
              </label>
            ))}
          </div>
          {fieldError && <span className="field-error">{fieldError.message}</span>}
        </div>
      );
    }

    if (q.type === "scale") {
      return (
        <div key={q.id} className={`question-group ${fieldError ? "field-invalid" : ""}`}>
          <label className="form-label">{q.label}</label>
          <div className="scale-group">
            {Array.from(
              { length: (q.max ?? 5) - (q.min ?? 1) + 1 },
              (_, i) => (q.min ?? 1) + i
            ).map((n) => (
              <label key={n} className="scale-option">
                <input
                  type="radio"
                  name={q.id}
                  value={n}
                  checked={parseInt(value) === n}
                  onChange={handleInputChange}
                  disabled={alreadyResponded}
                />
                <span className="scale-value">{n}</span>
              </label>
            ))}
          </div>
          <div className="scale-labels">
            <span>
              {(Array.isArray(q.labels) && q.labels[0]) ||
                (historical ? "Très insatisfait" : (q.min ?? 1))}
            </span>
            <span>
              {(Array.isArray(q.labels) && q.labels.at(-1)) ||
                (historical ? "Très satisfait" : (q.max ?? 5))}
            </span>
          </div>
          {fieldError && <span className="field-error">{fieldError.message}</span>}
        </div>
      );
    }

    if (q.type === "select") {
      return (
        <div key={q.id} className={`question-group ${fieldError ? "field-invalid" : ""}`}>
          <label className="form-label">{q.label}</label>
          <select
            name={q.id}
            value={value ?? ""}
            onChange={handleInputChange}
            disabled={alreadyResponded}
          >
            <option value="">-- Choisir --</option>
            {q.options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
          {fieldError && <span className="field-error">{fieldError.message}</span>}
        </div>
      );
    }

    if (q.type === "checkbox")
      return (
        <div key={q.id} className="question-group">
          <label className="form-label">{q.label}</label>
          {(Array.isArray(q.options) ? q.options : [q.label]).map((option) => (
            <label key={option} className="choice-label">
              <input
                type="checkbox"
                name={q.id}
                value={option}
                checked={Array.isArray(q.options) ? (value || []).includes(option) : !!value}
                onChange={handleInputChange}
                disabled={alreadyResponded}
              />
              {option}
            </label>
          ))}
          {fieldError && <span className="field-error">{fieldError.message}</span>}
        </div>
      );
    if (["text", "textarea", "email"].includes(q.type))
      return (
        <div key={q.id} className="question-group">
          <label className="form-label" htmlFor={q.id}>
            {q.label}
          </label>
          {q.type === "textarea" ? (
            <textarea
              id={q.id}
              name={q.id}
              value={value ?? ""}
              maxLength={q.maxLength}
              onChange={handleInputChange}
              disabled={alreadyResponded}
            />
          ) : (
            <input
              id={q.id}
              type={q.type}
              name={q.id}
              value={value ?? ""}
              maxLength={q.maxLength}
              onChange={handleInputChange}
              disabled={alreadyResponded}
            />
          )}
          {fieldError && <span className="field-error">{fieldError.message}</span>}
        </div>
      );
    return null;
  };

  // Contenu du formulaire
  const formContent = consultation?.schema ? (
    <>
      <div className="consultation-header">
        <h1 className="page-title">{consultation.title}</h1>
        <ShareButton
          consultation={consultation}
          scope={consultation?.scope || "local"}
          stats={localStats}
        />
      </div>
      <p className="section-description">
        {historical ? "Consultation sur la démocratie locale." : consultation.description} Les
        résultats présentés concernent {communityName}.
      </p>
      {!isConsultationOpen(consultation) && (
        <p>Cette consultation ne reçoit pas de réponses actuellement.</p>
      )}
      {qualified && (
        <p>
          {!qualificationSupported
            ? "Le mode de qualification n’est pas disponible."
            : personal
              ? "La participation requiert une déclaration de participation publique active sur cette instance."
              : "Connectez-vous avec votre compte personnel pour participer."}{" "}
          <a href="/profile">Votre profil citoyen</a>
        </p>
      )}

      {draftRestored && draftInfo && (
        <div className="consultation-draft-banner">
          <span>📝 Brouillon restauré (sauvegardé {formatDraftDate(draftInfo.savedAt)})</span>
          <button
            type="button"
            onClick={() => {
              if (draftKey) clearDraft(draftKey);
              setDraftInfo(null);
              setDraftRestored(false);
              window.location.reload();
            }}
            className="draft-clear-btn"
          >
            Recommencer
          </button>
        </div>
      )}

      {draftInfo && !draftRestored && !alreadyResponded && !submitted && (
        <div className="consultation-autosave-indicator">💾 Sauvegardé automatiquement</div>
      )}

      {error && <div className="consultation-error-banner">{error}</div>}

      {alreadyResponded && !submitted && (
        <>
          <div className="consultation-info-banner">
            <p>✅ Vous avez déjà participé à cette consultation. Merci !</p>
            <p>Consultez les résultats de cette instance ci-dessous.</p>
          </div>
          <ShareCallToAction
            consultation={consultation}
            scope={consultation?.scope || "local"}
            stats={localStats}
            message="Merci pour votre participation ! Partagez cette consultation pour amplifier la voix des citoyens."
          />
        </>
      )}

      <div className="landing-content">
        {consultation.schema.sections.map((section) => (
          <div key={section.id} className="question-set">
            <h2 className="section-title">{section.title}</h2>
            {section.optional && <p className="section-optional">(Section optionnelle)</p>}
            {section.questions.map(renderQuestion)}
          </div>
        ))}

        <button
          onClick={handleSubmit}
          disabled={
            formLoading || alreadyResponded || !isConsultationOpen(consultation) || !canParticipate
          }
          className="btn btn-primary submit-btn"
        >
          {formLoading
            ? "Envoi en cours..."
            : alreadyResponded
              ? "Vous avez déjà participé"
              : "Envoyer votre contribution"}
        </button>
      </div>
    </>
  ) : (
    <div className="loading">{error || "Chargement de la consultation..."}</div>
  );

  // Contenu des résultats
  const resultsContent = (
    <div className="results-container">
      <h2 className="section-title">Résultats — {communityName}</h2>

      {localStats && localStats.totalResponses > 0 ? (
        <>
          <p className="stats-summary">
            {localStats.totalResponses} réponse{localStats.totalResponses > 1 ? "s" : ""} locale
            {localStats.totalResponses > 1 ? "s" : ""}
          </p>

          {historical && localStats.byField?.satisfactionDemocratie?._average != null && (
            <ScoreSection
              title="Satisfaction démocratie locale"
              value={localStats.byField.satisfactionDemocratie._average}
              description="Note moyenne sur 5"
            />
          )}
          {historical && localStats.byField?.satisfactionTransparence?._average != null && (
            <ScoreSection
              title="Satisfaction transparence"
              value={localStats.byField.satisfactionTransparence._average}
              description="Note moyenne sur 5"
            />
          )}

          {!historical &&
            consultation?.schema.sections
              .flatMap((section) => section.questions)
              .map((q) => {
                const field = localStats.byField?.[q.id];
                if (!field) return null;
                return q.type === "scale" && field._average != null ? (
                  <ScoreSection
                    key={q.id}
                    title={q.label}
                    value={field._average}
                    max={q.max ?? 5}
                  />
                ) : (
                  <BarChartSection
                    key={q.id}
                    title={q.label}
                    data={Object.entries(field.values || {}).map(([name, value]) => ({
                      name,
                      value,
                    }))}
                  />
                );
              })}
          {/* Participation conseil */}
          {historical && localStats.byField?.participationConseil && (
            <PieChartSection
              title="Participation au conseil municipal"
              data={Object.entries(localStats.byField.participationConseil.values).map(
                ([name, value]) => ({ name, value })
              )}
            />
          )}

          {/* Sentiment d'écoute */}
          {historical && localStats.byField?.sentimentEcoute && (
            <BarChartSection
              title="Sentiment d'être écouté par les élus"
              data={Object.entries(localStats.byField.sentimentEcoute.values).map(
                ([name, value]) => ({ name, value })
              )}
            />
          )}
        </>
      ) : (
        <p className="no-results">
          {localStats ? "Aucune réponse locale pour le moment." : "Résultats indisponibles."}
        </p>
      )}

      {federation.status === "available" ? (
        <section className="space-y-4">
          <h2 className="section-title">Résultats fédérés</h2>
          <p>
            {federation.data.totalResponses} réponses sur {federation.data.sources.length}{" "}
            questionnaires associés (et non un nombre de personnes distinctes).
          </p>
          <table className="w-full text-left">
            <thead>
              <tr>
                <th>Instance</th>
                <th>Réponses</th>
              </tr>
            </thead>
            <tbody>
              {federation.data.sources.map((source) => (
                <tr key={source.consultation_id}>
                  <td>
                    {source.display_name} — {source.title}
                  </td>
                  <td>{source.results.totalResponses}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {consultation?.schema.sections
            .flatMap((section) => section.questions)
            .map((q) => {
              const aggregate = federation.data.byField[q.id];
              if (!aggregate) return null;
              return q.type === "scale" && aggregate._average != null ? (
                <ScoreSection
                  key={q.id}
                  title={q.label}
                  value={aggregate._average}
                  max={q.max ?? 5}
                />
              ) : (
                <BarChartSection
                  key={q.id}
                  title={q.label}
                  data={Object.entries(aggregate.values).map(([name, value]) => ({ name, value }))}
                />
              );
            })}
        </section>
      ) : (
        ["regional", "national"].includes(consultation?.scope) && (
          <p>
            {federation.status === "not_configured"
              ? "Aucun autre questionnaire associé à ces résultats."
              : federation.status === "loading"
                ? "Chargement des résultats fédérés…"
                : "Résultats fédérés indisponibles."}
          </p>
        )
      )}

      {/* Partage en fin de résultats */}
      {consultation && (
        <ShareCallToAction
          consultation={consultation}
          scope={consultation?.scope || "local"}
          stats={localStats}
          message="Partagez cette consultation pour recueillir davantage de réponses."
        />
      )}
    </div>
  );

  return (
    <ConsultationLayout
      formContent={formContent}
      resultsContent={resultsContent}
      submitted={submitted}
      stats={localStats}
      onRefresh={async () => {
        if (!consultation?.id) return;
        refreshFederation();
        try {
          setLocalStats(await getConsultationStats(consultation.id));
        } catch {
          setLocalStats(null);
        }
      }}
    />
  );
}
