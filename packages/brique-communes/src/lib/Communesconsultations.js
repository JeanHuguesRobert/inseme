// Historical consultation helpers, now using the shared scoped HTTP client.
import {
  getConfig,
  COMMUNITY_NAME as DEFAULT_COMMUNITY_NAME,
  REGION_NAME as DEFAULT_REGION_NAME,
  HASHTAG as DEFAULT_HASHTAG,
} from "@inseme/cop-host";
export * from "./civicConsultationClient.js";

const DRAFT_PREFIX = "consultation_draft_";

/**
 * Sauvegarde un brouillon de réponses dans localStorage
 * @param {string} consultationSlug - Slug de la consultation
 * @param {Object} responses - Les réponses partielles
 */
export function saveDraft(consultationSlug, responses) {
  try {
    const key = DRAFT_PREFIX + consultationSlug;
    const draft = {
      responses,
      savedAt: new Date().toISOString(),
    };
    localStorage.setItem(key, JSON.stringify(draft));
    return true;
  } catch (err) {
    console.warn("Impossible de sauvegarder le brouillon:", err);
    return false;
  }
}

/**
 * Récupère un brouillon sauvegardé
 * @param {string} consultationSlug - Slug de la consultation
 * @returns {{responses: Object, savedAt: string}|null}
 */
export function loadDraft(consultationSlug) {
  try {
    const key = DRAFT_PREFIX + consultationSlug;
    const stored = localStorage.getItem(key);
    if (!stored) return null;

    const draft = JSON.parse(stored);

    // Vérifier que le brouillon n'est pas trop vieux (7 jours)
    const savedAt = new Date(draft.savedAt);
    const now = new Date();
    const daysDiff = (now - savedAt) / (1000 * 60 * 60 * 24);

    if (daysDiff > 7) {
      clearDraft(consultationSlug);
      return null;
    }

    return draft;
  } catch (err) {
    console.warn("Erreur lecture brouillon:", err);
    return null;
  }
}

/**
 * Supprime un brouillon
 * @param {string} consultationSlug - Slug de la consultation
 */
export function clearDraft(consultationSlug) {
  try {
    const key = DRAFT_PREFIX + consultationSlug;
    localStorage.removeItem(key);
  } catch (err) {
    console.warn("Erreur suppression brouillon:", err);
  }
}

/**
 * Vérifie si un brouillon existe
 * @param {string} consultationSlug - Slug de la consultation
 * @returns {boolean}
 */
export function hasDraft(consultationSlug) {
  return loadDraft(consultationSlug) !== null;
}

/**
 * Formate la date de sauvegarde pour affichage
 * @param {string} isoDate - Date ISO
 * @returns {string} Date formatée
 */
export function formatDraftDate(isoDate) {
  const date = new Date(isoDate);
  const now = new Date();
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);

  if (diffMins < 1) return "à l'instant";
  if (diffMins < 60) return `il y a ${diffMins} min`;
  if (diffHours < 24) return `il y a ${diffHours}h`;

  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatStatsForChart(stats, field) {
  if (!stats?.byField?.[field]) return [];

  const fieldStats = stats.byField[field];

  // Si c'est un champ numérique (scale), retourner les stats numériques
  if (fieldStats._isNumeric) {
    return {
      average: Math.round(fieldStats._average * 10) / 10,
      count: fieldStats._count,
      min: fieldStats._min,
      max: fieldStats._max,
      // Aussi inclure la distribution pour histogramme
      distribution: Object.entries(fieldStats.values)
        .map(([name, value]) => ({ name: parseInt(name), value }))
        .sort((a, b) => a.name - b.name),
    };
  }

  // Sinon, formater pour un graphique pie/bar
  return Object.entries(fieldStats.values)
    .filter(([key]) => !key.startsWith("_"))
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);
}

export function getShareUrl(consultation, options = {}) {
  const { includeResults = false, utmSource = null, utmMedium = null } = options;

  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";
  const routeSlug =
    { "quasquara-2024": "quasquara", "democratie-locale-2024": "democratie-locale" }[
      consultation.slug
    ] || consultation.slug;
  let url = `${baseUrl}/consultation/${routeSlug}`;

  const params = new URLSearchParams();
  if (includeResults) {
    params.set("view", "results");
  }
  if (utmSource) {
    params.set("utm_source", utmSource);
    params.set("utm_medium", utmMedium || "social");
    params.set("utm_campaign", `consultation_${consultation.slug}`);
  }

  const queryString = params.toString();
  return queryString ? `${url}?${queryString}` : url;
}

/**
 * Génère le texte de partage pour une consultation
 * @param {Object} consultation - La consultation
 * @param {Object} options - Options (scope, stats, language)
 * @returns {Object} {title, text, hashtags}
 */
export function getShareText(consultation, options = {}) {
  const { scope = "local", stats = null } = options;

  const scopeEmoji =
    {
      local: "🏘️",
      regional: "🗺️",
      national: "🇫🇷",
    }[scope] || "📊";

  const scopeLabel =
    {
      local: getConfig("COMMUNITY_NAME", DEFAULT_COMMUNITY_NAME),
      regional: getConfig("REGION_NAME", DEFAULT_REGION_NAME),
      national: "France",
    }[scope] || getConfig("COMMUNITY_NAME", DEFAULT_COMMUNITY_NAME);

  let title = `${scopeEmoji} ${consultation.title}`;
  let text = consultation.description || "";

  if (stats?.totalResponses) {
    if (scope === "national" && stats.communeCount) {
      text += ` • ${stats.totalResponses} réponses de ${stats.communeCount} commune${stats.communeCount > 1 ? "s" : ""}`;
    } else {
      text += ` • ${stats.totalResponses} réponse${stats.totalResponses > 1 ? "s" : ""} à ${scopeLabel}`;
    }
  }

  text += " • Donnez votre avis !";

  const hashtags = [
    getConfig("HASHTAG", DEFAULT_HASHTAG).replace("#", ""),
    `democratie${scope === "local" ? "locale" : scope === "regional" ? "regionale" : "participative"}`,
    consultation.slug.replace(/-/g, ""),
  ];

  return { title, text, hashtags };
}

/**
 * Génère les liens de partage pour différentes plateformes
 * @param {Object} consultation - La consultation
 * @param {Object} options - Options (scope, stats)
 * @returns {Object} {twitter, facebook, linkedin, whatsapp, email, copy}
 */
export function getShareLinks(consultation, options = {}) {
  const url = getShareUrl(consultation, { utmSource: "share" });
  const { title, text, hashtags } = getShareText(consultation, options);
  const fullText = `${title}\n\n${text}`;
  const hashtagsStr = hashtags.map((h) => `#${h}`).join(" ");

  return {
    twitter: {
      name: "Twitter/X",
      icon: "𝕏",
      url: `https://twitter.com/intent/tweet?text=${encodeURIComponent(fullText)}&url=${encodeURIComponent(url)}&hashtags=${encodeURIComponent(hashtags.join(","))}`,
      color: "#000000",
    },
    facebook: {
      name: "Facebook",
      icon: "f",
      url: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}&quote=${encodeURIComponent(fullText)}`,
      color: "#1877f2",
    },
    linkedin: {
      name: "LinkedIn",
      icon: "in",
      url: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(url)}`,
      color: "#0a66c2",
    },
    whatsapp: {
      name: "WhatsApp",
      icon: "📱",
      url: `https://wa.me/?text=${encodeURIComponent(`${fullText}\n\n${url}`)}`,
      color: "#25d366",
    },
    telegram: {
      name: "Telegram",
      icon: "✈️",
      url: `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(fullText)}`,
      color: "#0088cc",
    },
    email: {
      name: "Email",
      icon: "✉️",
      url: `mailto:?subject=${encodeURIComponent(title)}&body=${encodeURIComponent(`${fullText}\n\n${url}\n\n${hashtagsStr}`)}`,
      color: "#ea4335",
    },
    copy: {
      name: "Copier le lien",
      icon: "📋",
      url: url,
      color: "#666666",
      action: "copy",
    },
  };
}

/**
 * Copie le lien de partage dans le presse-papiers
 * @param {Object} consultation - La consultation
 * @param {Object} options - Options
 * @returns {Promise<boolean>}
 */
export async function copyShareLink(consultation, options = {}) {
  try {
    const url = getShareUrl(consultation, options);
    await navigator.clipboard.writeText(url);
    return true;
  } catch (err) {
    console.error("Erreur copie lien:", err);
    // Fallback pour navigateurs anciens
    try {
      const textArea = document.createElement("textarea");
      textArea.value = getShareUrl(consultation, options);
      textArea.style.position = "fixed";
      textArea.style.left = "-999999px";
      document.body.appendChild(textArea);
      textArea.select();
      document.execCommand("copy");
      document.body.removeChild(textArea);
      return true;
    } catch {
      return false;
    }
  }
}

/**
 * Utilise l'API Web Share si disponible
 * @param {Object} consultation - La consultation
 * @param {Object} options - Options
 * @returns {Promise<boolean>}
 */
export async function nativeShare(consultation, options = {}) {
  if (!navigator.share) {
    return false;
  }

  try {
    const url = getShareUrl(consultation, { utmSource: "native_share" });
    const { title, text } = getShareText(consultation, options);

    await navigator.share({
      title,
      text,
      url,
    });
    return true;
  } catch (err) {
    if (err.name === "AbortError") {
      // L'utilisateur a annulé le partage
      return false;
    }
    console.error("Erreur partage natif:", err);
    return false;
  }
}

/**
 * Génère une image de partage (pour OpenGraph)
 * @param {Object} consultation - La consultation
 * @param {Object} stats - Statistiques optionnelles
 * @returns {string} URL de l'image
 */
export function getShareImageUrl(consultation, stats = null) {
  // Pour l'instant, retourne une URL d'image par défaut
  // Peut être étendu pour générer des images dynamiques via un service
  const baseUrl = typeof window !== "undefined" ? window.location.origin : "";

  // Vérifier si une image spécifique existe pour la consultation
  if (consultation.share_image) {
    return consultation.share_image;
  }

  // Image par défaut
  return `${baseUrl}/images/og-consultation.png`;
}

/**
 * Suit un événement de partage (analytics)
 * @param {string} consultationSlug - Slug de la consultation
 * @param {string} platform - Plateforme de partage
 * @param {string} scope - Portée (local/regional/national)
 */
export function trackShare(consultationSlug, platform, scope = "local") {
  // Envoyer l'événement à l'analytics si configuré
  if (typeof window !== "undefined" && window.gtag) {
    window.gtag("event", "share", {
      method: platform,
      content_type: "consultation",
      content_id: consultationSlug,
      custom_dimension_scope: scope,
    });
  }

  // Log pour debug
  console.log(`📤 Partage: ${consultationSlug} via ${platform} (${scope})`);
}
