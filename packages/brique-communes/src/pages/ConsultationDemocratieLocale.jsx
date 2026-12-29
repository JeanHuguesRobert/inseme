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
  validateResponses,
  getOwnConsultationResponse,
  isConsultationOpen,
  saveDraft,
  loadDraft,
  clearDraft,
  formatDraftDate,
} from "../lib/Communesconsultations.js";

const CONSULTATION_SLUG = "democratie-locale-2024";

export default function ConsultationDemocratieLocale() {
  const config = getDynamicConfig();
  const { communityName } = config;

  // État du formulaire
  const [formData, setFormData] = useState({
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
  });

  const [consultation, setConsultation] = useState(null);
  const [localStats, setLocalStats] = useState(null);
  const [submitted, setSubmitted] = useState(false);
  const [formLoading, setFormLoading] = useState(false);
  const [error, setError] = useState("");
  const [validationErrors, setValidationErrors] = useState([]);
  const [alreadyResponded, setAlreadyResponded] = useState(false);
  const [draftInfo, setDraftInfo] = useState(null);
  const [draftRestored, setDraftRestored] = useState(false);

  // Charger la consultation
  useEffect(() => {
    async function load() {
      try {
        const data = await getConsultationBySlug(CONSULTATION_SLUG);
        setConsultation(data);
        if (!data) setError("Cette consultation n’est pas publiée dans cette instance.");
      } catch {
        setError("Cette consultation est temporairement indisponible.");
      }
    }
    load();
  }, []);

  // Charger le brouillon
  useEffect(() => {
    const draft = loadDraft(CONSULTATION_SLUG);
    if (draft && !alreadyResponded) {
      setFormData((prev) => ({ ...prev, ...draft.responses }));
      setDraftInfo(draft);
      setDraftRestored(true);
      setTimeout(() => setDraftRestored(false), 5000);
    }
  }, [alreadyResponded]);

  // Sauvegarde auto du brouillon
  const saveDraftDebounced = useCallback(() => {
    if (consultation?.id && !alreadyResponded && !submitted) {
      const saved = saveDraft(CONSULTATION_SLUG, formData);
      if (saved) {
        setDraftInfo({ savedAt: new Date().toISOString() });
      }
    }
  }, [formData, alreadyResponded, submitted, consultation?.id]);

  useEffect(() => {
    const timer = setTimeout(saveDraftDebounced, 2000);
    return () => clearTimeout(timer);
  }, [formData, saveDraftDebounced]);

  // Vérifier si déjà répondu
  useEffect(() => {
    async function check() {
      if (!consultation?.id) return;
      try {
        const own = await getOwnConsultationResponse(consultation.id);
        setAlreadyResponded(!!own);
        if (own) setFormData((prev) => ({ ...prev, ...own.responses }));
      } catch {
        setError("Impossible de vérifier votre réponse précédente.");
      }
    }
    check();
  }, [consultation?.id]);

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

  const handleInputChange = (e) => {
    const { name, value, type, checked } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: type === "checkbox" ? checked : value,
    }));
  };

  const handleSubmit = async () => {
    if (!isConsultationOpen(consultation) || consultation.participation !== "open") {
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
      const result = await submitConsultationResponse(consultation.id, formData);

      if (!result.success) {
        if (result.error === "duplicate") {
          setError("Vous avez déjà participé à cette consultation.");
          setAlreadyResponded(true);
        } else {
          throw new Error(result.error || "Erreur lors de l'envoi");
        }
        setFormLoading(false);
        return;
      }

      // Succès
      clearDraft(CONSULTATION_SLUG);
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
            {[1, 2, 3, 4, 5].map((n) => (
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
            <span>Très insatisfait</span>
            <span>Très satisfait</span>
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
            value={value}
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

    return null;
  };

  // Contenu du formulaire
  const formContent = consultation?.schema ? (
    <>
      <div className="consultation-header">
        <h1 className="page-title">Baromètre de la démocratie locale</h1>
        <ShareButton
          consultation={{ slug: CONSULTATION_SLUG, title: "Baromètre de la démocratie locale" }}
          scope={consultation?.scope || "local"}
          stats={localStats}
        />
      </div>
      <p className="section-description">
        Consultation sur la démocratie locale. Les résultats présentés concernent {communityName}.
      </p>
      {!isConsultationOpen(consultation) && (
        <p>Cette consultation ne reçoit pas de réponses actuellement.</p>
      )}
      {consultation.participation === "qualified" && (
        <p>La participation qualifiée n’est pas encore disponible.</p>
      )}

      {draftRestored && draftInfo && (
        <div className="consultation-draft-banner">
          <span>📝 Brouillon restauré (sauvegardé {formatDraftDate(draftInfo.savedAt)})</span>
          <button
            type="button"
            onClick={() => {
              clearDraft(CONSULTATION_SLUG);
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
            consultation={{ slug: CONSULTATION_SLUG, title: "Baromètre de la démocratie locale" }}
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
            formLoading ||
            alreadyResponded ||
            !isConsultationOpen(consultation) ||
            consultation.participation !== "open"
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

          {localStats.byField?.satisfactionDemocratie?._average != null && (
            <ScoreSection
              title="Satisfaction démocratie locale"
              value={localStats.byField.satisfactionDemocratie._average}
              description="Note moyenne sur 5"
            />
          )}
          {localStats.byField?.satisfactionTransparence?._average != null && (
            <ScoreSection
              title="Satisfaction transparence"
              value={localStats.byField.satisfactionTransparence._average}
              description="Note moyenne sur 5"
            />
          )}

          {/* Participation conseil */}
          {localStats.byField?.participationConseil && (
            <PieChartSection
              title="Participation au conseil municipal"
              data={Object.entries(localStats.byField.participationConseil.values).map(
                ([name, value]) => ({ name, value })
              )}
            />
          )}

          {/* Sentiment d'écoute */}
          {localStats.byField?.sentimentEcoute && (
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

      <p>La comparaison fédérée entre instances n’est pas encore disponible.</p>

      {/* Partage en fin de résultats */}
      {consultation && (
        <ShareCallToAction
          consultation={{ slug: CONSULTATION_SLUG, title: "Baromètre de la démocratie locale" }}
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
        try {
          setLocalStats(await getConsultationStats(consultation.id));
        } catch {
          setLocalStats(null);
        }
      }}
    />
  );
}
