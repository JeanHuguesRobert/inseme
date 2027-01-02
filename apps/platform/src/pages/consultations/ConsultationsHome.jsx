// src/pages/consultations/ConsultationsHome.jsx
// Page d'accueil principale de la plateforme
// Structure : En-tête + Fil d'actualités + Consultation (foldable) + Accès rapides

import { useState, useEffect, useMemo } from "react";
import { Link } from "react-router-dom";
import { CONSULTATIONS } from "./index";
import { getDynamicConfig, CONSULTATION_SCOPES } from "../../constants.js";
import { getInstance, getConfig } from "../../lib/supabase.js";
import { useSupabase } from "../../contexts/SupabaseContext.jsx";
import { extractPetitionsFromConsultation } from "@inseme/kudocracy";
import { PetitionLinks } from "../../components/common/PetitionLink";
import {
  getActiveConsultations,
  personalConsultationBearer,
  hasAlreadyResponded,
  isConsultationOpen,
  getConsultationStats,
} from "../../lib/consultations.js";
import FilNewsFeed from "../../components/fil/FilNewsFeed";
import GestureHeaderMenu from "../../components/layout/GestureHeaderMenu";
import SiteFooter from "../../components/layout/SiteFooter";
import "./ConsultationsHome.css";

/**
 * Carte d'accès rapide vers une fonctionnalité
 */
function QuickAccessCard({ to, icon, title, description, reloadDocument = false }) {
  return (
    <Link to={to} reloadDocument={reloadDocument} className="quick-access-card">
      <span className="quick-access-icon">{icon}</span>
      <span className="quick-access-title">{title}</span>
      <span className="quick-access-desc">{description}</span>
    </Link>
  );
}

/**
 * Page d'accueil principale
 * - En-tête avec hashtag et ville
 * - Fil d'actualités (5 derniers items)
 * - Section consultation repliable (foldable)
 * - Accès rapides aux autres fonctionnalités
 */
export default function ConsultationsHome() {
  const { session } = useSupabase();
  const bearer = personalConsultationBearer(session);
  const config = getDynamicConfig();
  const instance = getInstance();
  const civic = instance?.source === "civic-origin";
  const livingBookUrl = civic ? getConfig("living_book_url", null, instance.instanceId) : null;
  const livingBookLabel = civic
    ? getConfig("living_book_label", "Livre Vivant", instance.instanceId)
    : null;
  const cityName = civic ? instance.displayName : config.cityName;
  const movementName = civic ? instance.displayName : config.movementName;
  const communityName = civic ? instance.displayName : config.communityName;
  const cityTagline = civic ? "" : config.cityTagline;
  const hashtag = civic ? instance.displayName : config.hashtag;

  // État replié/déplié de la section consultation (persisté)
  const [sectionOpen, setSectionOpen] = useState(() => {
    const saved = localStorage.getItem("consultationSectionOpen");
    return saved !== null ? JSON.parse(saved) : true;
  });

  // Persister l'état replié/déplié
  useEffect(() => {
    localStorage.setItem("consultationSectionOpen", JSON.stringify(sectionOpen));
  }, [sectionOpen]);

  // État des consultations depuis la base de données
  const [dbConsultations, setDbConsultations] = useState([]);
  const [participation, setParticipation] = useState(null);
  const [consultationStats, setConsultationStats] = useState({});
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  // Consultation "à la une" (aléatoire mais stable pendant la session)
  const featuredConsultation = useMemo(() => {
    if (CONSULTATIONS.length === 0) return null;
    // Utiliser une seed basée sur la date pour avoir la même consultation "à la une" pendant 24h
    const today = new Date().toDateString();
    const seed = today.split("").reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const index = seed % CONSULTATIONS.length;
    return CONSULTATIONS[index];
  }, []);

  // Charger les données depuis la base
  useEffect(() => {
    async function loadData() {
      setLoading(true);
      setLoadError(false);

      try {
        // Récupérer les consultations actives depuis la DB
        const active = await getActiveConsultations();
        setDbConsultations(active);

        // Récupérer les stats pour chaque consultation
        const statsPromises = active.map(async (consultation) => {
          const stats = await getConsultationStats(consultation.id).catch(() => null);
          return { slug: consultation.slug, stats };
        });

        const allStats = await Promise.all(statsPromises);
        const statsMap = {};
        allStats.forEach(({ slug, stats }) => {
          statsMap[slug] = stats;
        });
        setConsultationStats(statsMap);
      } catch (err) {
        console.error("Erreur chargement consultations:", err);
        setLoadError(true);
      }

      setLoading(false);
    }

    loadData();
  }, []);

  // Receipts are private to the current session (or browser token for
  // open consultations). Never show an earlier account's delayed response.
  useEffect(() => {
    let current = true;
    Promise.all(
      dbConsultations.map(async (c) => [
        c.slug,
        await hasAlreadyResponded(c.id, c.participation === "qualified" ? { bearer } : {}).catch(
          () => false
        ),
      ])
    ).then((entries) => {
      if (current) setParticipation({ bearer, status: Object.fromEntries(entries) });
    });
    return () => {
      current = false;
    };
  }, [dbConsultations, bearer]);
  const participationStatus = participation?.bearer === bearer ? participation.status : null;

  // Fusionner les données du catalogue avec celles de la DB
  const enrichedConsultations = useMemo(() => {
    return dbConsultations.map((dbItem) => {
      const catalogItem = CONSULTATIONS.find((c) => c.slug === dbItem.slug) || {};
      return {
        ...catalogItem,
        ...dbItem,
        hasResponded: participationStatus?.[dbItem.slug] || false,
        stats: consultationStats[dbItem.slug] || null,
      };
    });
  }, [dbConsultations, participationStatus, consultationStats]);

  // Consultation à la une enrichie
  const enrichedFeatured =
    enrichedConsultations.find((c) => c.slug === featuredConsultation?.slug) ||
    enrichedConsultations[0];

  // Autres consultations (sans la featured)
  const otherConsultations = enrichedConsultations.filter((c) => c.slug !== enrichedFeatured?.slug);

  // Fonction pour obtenir l'URL d'une consultation
  const getConsultationUrl = (slug) => {
    if (slug === "quasquara-2024") return "/consultation";
    if (slug === "democratie-locale-2024") return "/consultation/democratie-locale";
    return `/consultation/${encodeURIComponent(slug)}`;
  };

  // Fonction pour obtenir l'icône du scope
  const getScopeInfo = (scope) => {
    return CONSULTATION_SCOPES[scope] || CONSULTATION_SCOPES.local;
  };

  if (loading) {
    return (
      <div className="app-shell">
        <a href="#mainContent" className="skip-link">
          Aller au contenu principal
        </a>
        <GestureHeaderMenu />
        <main id="mainContent" className="consultations-home">
          <div className="loading-container">
            <p>Chargement...</p>
          </div>
        </main>
        <SiteFooter />
      </div>
    );
  }

  return (
    <div className="app-shell">
      <a href="#mainContent" className="skip-link">
        Aller au contenu principal
      </a>
      <GestureHeaderMenu />
      <main id="mainContent" className="consultations-home">
        {/* En-tête principal avec hashtag */}
        <header className="home-hero">
          <div className="hero-content">
            <div className="hero-hashtag">{hashtag}</div>
            <div className="hero-divider"></div>
            <div className="hero-city">
              {String(cityName).toUpperCase()}
              <br />
              <span className="hero-tagline">{cityTagline}</span>
            </div>
          </div>
        </header>

        {civic && (
          <section aria-label="État des fonctionnalités">
            <p>
              Les fonctionnalités de cette instance évoluent en continu. Certaines sont encore en
              développement.
            </p>
            <p>
              <Link to="/profile">Votre profil citoyen</Link> ·{" "}
              <Link to="/users">Annuaire public des usagers</Link>
              {livingBookUrl && (
                <>
                  {" "}
                  · <a href={livingBookUrl}>{livingBookLabel}</a>
                </>
              )}
              {instance.subdomain === "pertitellu-corte" && (
                <>
                  {" "}
                  · <a href="/archives">Archives</a>
                </>
              )}
            </p>
          </section>
        )}

        {/* Fil d'actualités */}
        <section className="news-section">
          <FilNewsFeed limit={5} />
        </section>

        {/* Section Consultations (repliable) */}
        <section className="consultation-section">
          <button
            type="button"
            onClick={() => setSectionOpen((open) => !open)}
            className="section-toggle"
            aria-expanded={sectionOpen}
          >
            <span>📊 Consultations citoyennes {movementName}</span>
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className={`toggle-icon ${sectionOpen ? "open" : ""}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </button>

          {sectionOpen && (
            <div className="consultation-content">
              {/* Consultation à la une */}
              {enrichedFeatured && (
                <div className="featured-section">
                  <h3 className="subsection-label">✨ À la une</h3>
                  <article
                    className={`featured-card ${enrichedFeatured.hasResponded ? "responded" : ""}`}
                  >
                    <div className="featured-content">
                      <div className="featured-badges">
                        <span
                          className="scope-badge"
                          style={{ background: getScopeInfo(enrichedFeatured.scope).color }}
                        >
                          {getScopeInfo(enrichedFeatured.scope).icon}{" "}
                          {getScopeInfo(enrichedFeatured.scope).label}
                        </span>
                        {enrichedFeatured.hasResponded && (
                          <span className="responded-badge">✓ Vous avez participé</span>
                        )}
                      </div>

                      <h4 className="featured-title">{enrichedFeatured.title}</h4>
                      <p className="featured-description">{enrichedFeatured.description}</p>
                      {enrichedFeatured.scope === "national" && (
                        <p>Comparaison fédérée selon les questionnaires associés.</p>
                      )}

                      {enrichedFeatured.stats && (
                        <p className="featured-stats">
                          {enrichedFeatured.stats.totalResponses || 0} participation
                          {enrichedFeatured.stats.totalResponses > 1 ? "s" : ""}
                        </p>
                      )}

                      <Link
                        to={
                          getConsultationUrl(enrichedFeatured.slug) +
                          (enrichedFeatured.hasResponded || !isConsultationOpen(enrichedFeatured)
                            ? "?view=results"
                            : "")
                        }
                        className="featured-cta"
                      >
                        {enrichedFeatured.hasResponded || !isConsultationOpen(enrichedFeatured)
                          ? "Voir les résultats"
                          : "Participer"}
                      </Link>

                      <PetitionLinks
                        petitions={extractPetitionsFromConsultation(enrichedFeatured)}
                      />
                    </div>

                    <div className="featured-visual">
                      <div className="visual-placeholder">
                        <span className="visual-icon">📊</span>
                      </div>
                    </div>
                  </article>
                </div>
              )}

              {/* Autres consultations */}
              {otherConsultations.length > 0 && (
                <div className="other-section">
                  <h3 className="subsection-label">📋 Autres consultations publiées</h3>
                  <div className="consultations-grid">
                    {otherConsultations.map((consultation) => (
                      <ConsultationCard
                        key={consultation.slug}
                        consultation={consultation}
                        url={getConsultationUrl(consultation.slug)}
                        scopeInfo={getScopeInfo(consultation.scope)}
                      />
                    ))}
                  </div>
                </div>
              )}

              {enrichedConsultations.length === 0 && (
                <div className="no-consultations">
                  <p>
                    {loadError
                      ? "Catalogue des consultations indisponible."
                      : "Aucune consultation publiée pour le moment."}
                  </p>
                </div>
              )}
            </div>
          )}
        </section>

        {/* Accès rapides aux fonctionnalités */}
        <section className="quick-access-section">
          <h2 className="section-label">🚀 Accès rapides</h2>
          <div className="quick-access-grid">
            <QuickAccessCard
              to="/kudocracy"
              icon="🗳️"
              title="Propositions"
              description={
                civic
                  ? "Consulter les propositions ; nouvelles contributions en développement"
                  : "Votez et proposez des idées"
              }
            />
            <QuickAccessCard
              to="/wiki"
              reloadDocument={civic && instance.subdomain === "pertitellu-corte"}
              icon="📖"
              title="Wiki"
              description={
                civic && instance.subdomain === "pertitellu-corte"
                  ? "Documents publics — lecture seule"
                  : "Base de connaissances collaborative"
              }
            />
            <QuickAccessCard
              to="/social"
              icon="☕"
              title={civic ? "Discussions" : "Café Pertitellu"}
              description="Discussions et échanges"
            />
            <QuickAccessCard
              to="/gazette"
              icon="📰"
              title="La Gazette"
              description="Actualités locales"
            />
            <QuickAccessCard to="/bob" icon="🤖" title="Ophélia" description="Assistant IA" />
            <QuickAccessCard
              to="/incidents"
              icon="🚨"
              title="Incidents"
              description="Signaler un problème"
            />
            <QuickAccessCard
              to="/agenda"
              icon="📆"
              title="Agenda"
              description="Événements à venir"
            />
            <QuickAccessCard
              to="/transparence"
              icon="🔍"
              title="Transparence"
              description="Observatoire municipal"
            />
          </div>
        </section>

        {/* Informations sur le système */}
        <section className="info-section">
          <h2 className="section-label">ℹ️ À propos des consultations</h2>
          <div className="info-content">
            <p>
              Les consultations citoyennes permettent de recueillir l'avis des habitants sur des
              sujets importants. Vos réponses individuelles ne sont pas publiées ; les statistiques
              agrégées éclairent la prise de décision démocratique.
            </p>
            <div className="scope-legend">
              <h3>Types de consultations :</h3>
              <ul>
                <li>
                  <span
                    className="scope-icon"
                    style={{ background: CONSULTATION_SCOPES.local.color }}
                  >
                    {CONSULTATION_SCOPES.local.icon}
                  </span>
                  <strong>Locale</strong> — Concerne uniquement {communityName}
                </li>
                <li>
                  <span
                    className="scope-icon"
                    style={{ background: CONSULTATION_SCOPES.regional.color }}
                  >
                    {CONSULTATION_SCOPES.regional.icon}
                  </span>
                  <strong>Régionale</strong> — À l'échelle de la région
                </li>
                <li>
                  <span
                    className="scope-icon"
                    style={{ background: CONSULTATION_SCOPES.national.color }}
                  >
                    {CONSULTATION_SCOPES.national.icon}
                  </span>
                  <strong>Nationale</strong> — Permet de comparer avec d'autres communes
                </li>
              </ul>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}

/**
 * Carte de consultation (pour la grille)
 */
function ConsultationCard({ consultation, url, scopeInfo }) {
  const petitions = extractPetitionsFromConsultation(consultation);

  return (
    <article className={`consultation-card ${consultation.hasResponded ? "responded" : ""}`}>
      <div className="card-header">
        <span className="scope-badge small" style={{ background: scopeInfo.color }}>
          {scopeInfo.icon}
        </span>
        {consultation.hasResponded && (
          <span className="responded-indicator" title="Vous avez participé">
            ✓
          </span>
        )}
      </div>

      <h3 className="card-title">{consultation.title}</h3>
      <p className="card-description">{consultation.description}</p>

      {consultation.stats && (
        <p className="card-stats">
          {consultation.stats.totalResponses || 0} réponse
          {consultation.stats.totalResponses > 1 ? "s" : ""}
        </p>
      )}

      <Link
        to={
          url +
          (consultation.hasResponded || !isConsultationOpen(consultation) ? "?view=results" : "")
        }
        className="card-link"
      >
        {consultation.hasResponded || !isConsultationOpen(consultation)
          ? "Voir les résultats →"
          : "Participer →"}
      </Link>

      {/* Pétitions en version compacte */}
      <PetitionLinks petitions={petitions} compact />
    </article>
  );
}
