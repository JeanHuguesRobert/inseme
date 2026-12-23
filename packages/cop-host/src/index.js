/**
 * @inseme/cop-host
 * Centralisation de la logique d'hébergement et d'infrastructure pour les applications Inseme.
 */

// Core & Common
export * from "./config/instanceConfig.client.js";
export * from "./config/instanceConfig.core.js";
export * from "./constants.js";

// Client-side helpers (exportés via des chemins spécifiques ou ici)
// Note: Certains de ces modules dépendent de browser APIs (window, etc.)
// Ils ne devraient être importés que dans le frontend.
export {
  getSupabase,
  initializeSupabase,
  initSupabase,
  initSupabaseWithInstance,
  isSupabaseReady,
  resetSupabase,
  getConfig,
  getAllConfigKeys,
  getInstance,
} from "./client/supabase.js";
export {
  resolveInstance,
  getInstanceParam,
  extractSubdomain,
  getSubdomain,
} from "./lib/instanceResolver.js";

// Common libs
export * from "./lib/formatDate.js";
export * from "./lib/userDisplay.js";
export * from "./lib/userUtils.js";
export * from "./entities/User.js";
export * from "./lib/permissions.js";
export * from "./lib/socialMetadata.js";
export * from "./lib/useStatusOperations.js";
export * from "./lib/useCurrentUser.js";
export { wrapFetch } from "./client/fetch.js";
export * from "./hooks/useVoiceRecorder.js";
export * from "./hooks/useSupabaseAuth.js";
export * from "./lib/useUserProfile.js";
export * from "./lib/metadata.js";
export * from "./lib/template.js";
export * from "./lib/userTransform.js";
export * from "./lib/storage.js";
export * from "./lib/useGroup.js";
export * from "./lib/SafeEval.js";
export * from "./lib/propositions.js";
export * from "./lib/postPredicates.js";
export * from "./lib/postActions.js";

// Contexts
export * from "./contexts/Cop-hostCurrentUserContext";
export * from "./contexts/CurrentUserContext.js";

// Components
export { default as CommentSection } from "./components/Cop-hostCommentSection";
export { default as FacebookShareButton } from "./components/FacebookShareButton";
export { default as ShareMenu } from "./components/ShareMenu";
export { Icon as default, Icon } from "./components/Cop-hostIcon";
export { default as CommentForm } from "./components/CommentForm";
export { default as ReactionPicker } from "./components/ReactionPicker";

// Logging infrastructure
export { nodeLogger, logFunctionExecution, withLogging } from "./lib/logging/node-logger.js";
export {
  edgeLogger,
  setConfigAdapter,
  logRequest,
  logResponse,
  logError,
} from "./lib/logging/edge-logger.js";
