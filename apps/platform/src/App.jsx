// src/App.jsx

import { lazy, Suspense } from "react";
import { Routes, Route, Navigate, useParams } from "react-router-dom";
import { registerSW } from "virtual:pwa-register";
import Methodologie from "./pages/Methodologie";
import GlobalStatusIndicator from "./components/common/GlobalStatusIndicator";
import JhnNavigation from "./components/common/JhnNavigation";
import Audit from "./pages/Audit";
import Kudocracy from "./pages/Kudocracy";
import Bob from "./pages/Bob";
import Proposition from "./pages/Proposition";
import Transparence from "./pages/Transparence";
import Survey from "./pages/Survey";
import { LegalPage } from "./components/common/LegalLinks";
import PublicBrowser from "./components/features/PublicBrowser";
import Social from "./pages/Social";
import GroupPage from "./pages/GroupPage";
import GroupCreate from "./pages/GroupCreate";
import GroupEdit from "./pages/GroupEdit";
import PostPage from "./pages/PostPage";
import PostCreate from "./pages/PostCreate";
import PostEdit from "./pages/PostEdit";
import PostLocationPicker from "./pages/PostLocationPicker";
import UserProfile from "./pages/UserProfile";
import CivicProfile from "./pages/CivicProfile";
import CivicSocial, { CivicSocialDevelopment } from "./pages/CivicSocial";
import CivicUsers from "./pages/CivicUsers";
import { useSupabase } from "./contexts/SupabaseContext.jsx";
import UserPage from "./pages/UserPage";
import VotingDashboard from "../../../packages/brique-kudocracy/src/components/kudocracy/VotingDashboard";
import UserDashboard from "./pages/UserDashboard";
import HomeDashboard from "./pages/HomeDashboard";
import GlobalDashboard from "./components/common/GlobalDashboard";
import SocialDashboard from "./pages/SocialDashboard";
import SubscriptionFeed from "./pages/SubscriptionFeed";
import Contact from "./pages/Contact";
import FacebookDeletionInstructions from "./pages/FacebookDeletionInstructions";
import OAuthCallback from "./pages/OAuthCallback";
import FacebookDeletionStatus from "./pages/FacebookDeletionStatus";
import OAuthConsent from "./pages/OAuthConsent";
import McpOAuthConsent from "./pages/McpOAuthConsent";
import DataCollector from "./pages/DataCollector";
// Lazy-loaded admin components (separate chunk - only loads when visiting /admin/*)
const Admin = lazy(() => import("./pages/Admin"));
const DataReview = lazy(() => import("./pages/admin/DataReview"));
const Entities = lazy(() => import("./pages/admin/Entities"));
// JHR, un swagger is React 19 compatible, was: const AdminAPI = lazy(() => import("./pages/admin/AdminAPI"));
const CopAdmin = lazy(() => import("./pages/admin/CopAdmin"));
const SaasAdmin = lazy(() => import("./pages/admin/SaasAdmin"));
const LeadsAdmin = lazy(() => import("./pages/admin/LeadsAdmin"));
const VaultConfig = lazy(() => import("./pages/admin/VaultConfig"));

import TransparenceLanding from "./pages/TransparenceLanding";
import TransparenceVitrine from "./pages/TransparenceVitrine";
import Gazette from "./pages/Gazette";
import Agenda from "./pages/Agenda";
import Incidents from "./pages/Incidents";
import IncidentEditor from "./pages/IncidentEditor";
import IncidentPage from "./pages/IncidentPage";
import SurveyModeEmploi from "./pages/SurveyModeEmploi";
import MarkdownViewer from "../../../packages/ui/src/components/MarkdownViewer";
import PublicFileHandler from "./components/common/PublicFileHandler";
import NotFound from "./pages/NotFound";
import FilFeed from "./components/fil/FilFeed";
import FilSubmissionForm from "./components/fil/FilSubmissionForm";
import FilGuidelines from "./components/fil/FilGuidelines";
import FilFAQ from "./components/fil/FilFAQ";
import CopCoreLandingPage from "./pages/CopCoreLandingPage";
import OpheliaLandingPage from "./pages/OpheliaLandingPage";
import FeatureRoute from "./components/common/FeatureRoute";
import { FEATURES } from "./lib/features.js";
import { BRIQUES } from "./generated/brique-registry.js";
import { BriqueRoute } from "./components/common/BriqueRoute";

// Consultation active (module séparé)
import ConsultationsHome from "./pages/consultations/ConsultationsHome";
import ConsultationQuasquara from "./pages/consultations/ConsultationQuasquara";
const ConsultationDemocratieLocale = lazy(
  () => import("@inseme/brique-communes/pages/ConsultationDemocratieLocale")
);

import FractalFeedPage from "./pages/FractalFeedPage";
import CafeSessionPage from "./pages/CafeSessionPage";
import HomeRoute from "./pages/HomeRoute";
import NasaPage from "./pages/NasaPage";
import JhnPressPage from "./pages/JhnPressPage";
import InteractionsDeskPage from "./pages/InteractionsDeskPage";
import CopPrincipalConsentPage from "./pages/CopPrincipalConsentPage";
import ResetPasswordPage from "./pages/ResetPasswordPage";
import PrincipalAgentMailPage from "./pages/PrincipalAgentMailPage";
import { isOleoleFacade } from "@inseme/brique-oleole/src/lib/facade-host.js";

const OleoleHome = lazy(() => import("@inseme/brique-oleole/src/pages/OleoleHome.jsx"));
const OleoleLegal = lazy(() => import("@inseme/brique-oleole/src/pages/OleoleLegal.jsx"));

// Suspense wrapper for lazy-loaded routes
const LazyRoute = ({ children }) => (
  <Suspense fallback={<div className="p-8 text-center text-gray-500">Chargement...</div>}>
    {children}
  </Suspense>
);

function ConsultationQuestionnaireRoute({ historicalSlug }) {
  const { slug } = useParams();
  const { session } = useSupabase();
  const selected = historicalSlug || slug;
  return (
    <LazyRoute>
      <ConsultationDemocratieLocale
        key={selected + ":" + (session?.user?.id || "visitor")}
        slug={selected}
        session={session}
      />
    </LazyRoute>
  );
}

export function App({ instance } = {}) {
  const civic = instance?.source === "civic-origin";
  const profilePage = civic ? <CivicProfile instance={instance} /> : <UserProfile />;
  // Olé Olé façade: hide civic chrome; John remains the service agent.
  const oleoleFacade = typeof window !== "undefined" && isOleoleFacade();

  return (
    <>
      {!oleoleFacade ? <GlobalStatusIndicator /> : null}
      {!oleoleFacade ? <JhnNavigation /> : null}
      <Routes>
        <Route path="/" element={<HomeRoute />} />
        <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
        <Route
          path="/legal/legal"
          element={
            oleoleFacade ? (
              <LazyRoute>
                <OleoleLegal />
              </LazyRoute>
            ) : (
              <Navigate to="/" replace />
            )
          }
        />
        <Route
          path="/legal/terms"
          element={
            oleoleFacade ? (
              <LazyRoute>
                <OleoleLegal />
              </LazyRoute>
            ) : (
              <LegalPage type="terms" civic={civic} />
            )
          }
        />
        <Route
          path="/legal/privacy"
          element={
            oleoleFacade ? (
              <LazyRoute>
                <OleoleLegal />
              </LazyRoute>
            ) : (
              <LegalPage type="privacy" civic={civic} />
            )
          }
        />
        {/* Explicit path also works on jhn.* for testing: /oleole or /?facade=oleole */}
        <Route
          path="/oleole"
          element={
            <LazyRoute>
              <OleoleHome registerServiceWorker={registerSW} />
            </LazyRoute>
          }
        />
        <Route
          path="/oleole/*"
          element={
            <LazyRoute>
              <OleoleHome registerServiceWorker={registerSW} />
            </LazyRoute>
          }
        />
        <Route path="/cop/agent/mail" element={<PrincipalAgentMailPage />} />
        <Route path="/nasa" element={<NasaPage />} />
        <Route path="/presse" element={<JhnPressPage />} />
        <Route path="/interactions" element={<InteractionsDeskPage />} />
        <Route path="/cop/consent/:challengeId" element={<CopPrincipalConsentPage />} />
        <Route path="/ophelia-land" element={<OpheliaLandingPage />} />
        <Route path="/cop-core" element={<CopCoreLandingPage />} />
        <Route path="/consultations" element={<ConsultationsHome />} />
        <Route path="/consultation" element={<ConsultationQuasquara />} />
        <Route path="/consultation/quasquara" element={<ConsultationQuasquara />} />
        <Route
          path="/consultation/democratie-locale"
          element={<ConsultationQuestionnaireRoute historicalSlug="democratie-locale-2024" />}
        />
        <Route path="/consultation/:slug" element={<ConsultationQuestionnaireRoute />} />
        <Route path="/transparence" element={<Transparence />} />
        <Route path="/transparence/engagement" element={<TransparenceLanding />} />
        <Route path="/transparence/communes" element={<TransparenceVitrine />} />
        <Route path="/engagement" element={<TransparenceLanding />} />
        <Route path="/methodologie" element={<Methodologie />} />
        <Route path="/audit" element={<Audit />} />
        <Route
          path="/kudocracy"
          element={
            <LazyRoute>
              <Kudocracy />
            </LazyRoute>
          }
        />
        <Route path="/propositions/:id" element={<Proposition />} />
        <Route path="/proposition/:id" element={<Proposition />} />
        {/* John = primary conversational surface for personal Twin (JHN) */}
        <Route
          path="/john"
          element={
            <FeatureRoute feature={FEATURES.CHATBOT}>
              <Bob />
            </FeatureRoute>
          }
        />
        <Route
          path="/bob"
          element={
            <FeatureRoute feature={FEATURES.CHATBOT}>
              <Bob />
            </FeatureRoute>
          }
        />
        <Route
          path="/ophelia"
          element={
            <FeatureRoute feature={FEATURES.CHATBOT}>
              <Bob />
            </FeatureRoute>
          }
        />
        {/* Dynamic Briques Routes — skip briques without routes (e.g. library packages) */}
        {(BRIQUES || []).flatMap((brique) =>
          (brique.routes || []).map((route) => (
            <Route
              key={`${brique.id}-${route.path}`}
              path={route.path.endsWith("/*") ? route.path : `${route.path}/*`}
              element={<BriqueRoute brique={brique} route={route} />}
            />
          ))
        )}

        <Route path="/privacy" element={<LegalPage type="privacy" civic={civic} />} />
        <Route path="/terms" element={<LegalPage type="terms" civic={civic} />} />
        <Route path="/survey" element={<Survey />} />
        <Route path="/markdown-viewer" element={<MarkdownViewer />} />
        <Route path="/docs/*" element={<PublicFileHandler />} />
        <Route path="/survey-mode-emploi" element={<SurveyModeEmploi />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/browser/*" element={<PublicBrowser />} />
        <Route
          path="/gazette"
          element={civic ? <CivicSocial instance={instance} mode="gazette" /> : <Gazette />}
        />
        <Route
          path="/gazette/:name"
          element={civic ? <CivicSocial instance={instance} mode="gazette" /> : <Gazette />}
        />
        <Route path="/agenda" element={<Agenda />} />
        <Route path="/incidents" element={<Incidents />} />
        <Route path="/incidents/new" element={<IncidentEditor />} />
        <Route path="/incidents/:id" element={<IncidentPage />} />
        <Route path="/incidents/:id/edit" element={<IncidentEditor />} />
        <Route
          path="/social"
          element={
            <FeatureRoute feature={FEATURES.SOCIAL}>
              <LazyRoute>{civic ? <CivicSocial instance={instance} /> : <Social />}</LazyRoute>
            </FeatureRoute>
          }
        />
        {civic && <Route path="/users" element={<CivicUsers instance={instance} />} />}
        <Route
          path="/users/:id"
          element={civic ? <CivicUsers instance={instance} /> : <UserPage />}
        />
        <Route path="/dashboard" element={<HomeDashboard />} />
        <Route path="/user-dashboard" element={<UserDashboard />} />
        <Route path="/global-dashboard" element={<GlobalDashboard />} />
        <Route
          path="/social-dashboard"
          element={
            civic ? <CivicSocialDevelopment title="Tableau de bord social" /> : <SocialDashboard />
          }
        />
        <Route path="/voting-dashboard" element={<VotingDashboard />} />
        <Route path="/data-collector" element={<DataCollector />} />
        <Route path="/user-profile" element={profilePage} />
        <Route path="/profile" element={profilePage} />
        <Route
          path="/admin/data-review"
          element={
            <LazyRoute>
              <DataReview />
            </LazyRoute>
          }
        />
        <Route
          path="/admin/cop"
          element={
            <LazyRoute>
              <CopAdmin />
            </LazyRoute>
          }
        />
        <Route
          path="/admin/saas"
          element={
            <LazyRoute>
              <SaasAdmin />
            </LazyRoute>
          }
        />
        <Route
          path="/admin/leads"
          element={
            <LazyRoute>
              <LeadsAdmin />
            </LazyRoute>
          }
        />
        <Route
          path="/admin/vault"
          element={
            <LazyRoute>
              <VaultConfig />
            </LazyRoute>
          }
        />
        <Route
          path="/admin"
          element={
            <LazyRoute>
              <Admin />
            </LazyRoute>
          }
        />
        <Route
          path="/admin/entities"
          element={
            <LazyRoute>
              <Entities />
            </LazyRoute>
          }
        />
        <Route
          path="/subscriptions"
          element={civic ? <CivicSocialDevelopment title="Abonnements" /> : <SubscriptionFeed />}
        />
        {civic && (
          <Route path="/groups" element={<CivicSocial instance={instance} mode="groups" />} />
        )}
        <Route
          path="/groups/new"
          element={civic ? <CivicSocialDevelopment title="Créer un groupe" /> : <GroupCreate />}
        />
        <Route
          path="/groups/:id"
          element={
            <LazyRoute>
              {civic ? <CivicSocial instance={instance} mode="group" /> : <GroupPage />}
            </LazyRoute>
          }
        />
        <Route
          path="/groups/:id/edit"
          element={civic ? <CivicSocialDevelopment title="Modifier le groupe" /> : <GroupEdit />}
        />
        <Route
          path="/posts/new"
          element={
            civic ? <CivicSocialDevelopment title="Créer une publication" /> : <PostCreate />
          }
        />
        <Route
          path="/posts/:id"
          element={civic ? <CivicSocial instance={instance} mode="post" /> : <PostPage />}
        />
        <Route
          path="/posts/:id/edit"
          element={
            civic ? <CivicSocialDevelopment title="Modifier la publication" /> : <PostEdit />
          }
        />
        <Route path="/posts/location-picker" element={<PostLocationPicker />} />
        <Route
          path="/oauth/facebook/deletion-instructions"
          element={<FacebookDeletionInstructions />}
        />
        <Route path="/oauth/facebook/deletion-status" element={<FacebookDeletionStatus />} />
        <Route path="/oauth/:provider/callback" element={<OAuthCallback />} />
        <Route path="/oauth/consent" element={<OAuthConsent />} />
        <Route path="/oauth/authorize" element={<McpOAuthConsent />} />
        {/* Missions/tasks UI lives in brique-tasks as /projects/* (see BRIQUES registry).
            Legacy /missions and /tasks paths referenced removed components (MissionsPage, etc.). */}
        <Route path="/missions/*" element={<Navigate to="/projects" replace />} />
        <Route path="/tasks/*" element={<Navigate to="/projects" replace />} />

        <Route
          path="/fil/*"
          element={
            <FeatureRoute feature={FEATURES.FIL}>
              <Routes>
                <Route index element={<FilFeed />} />
                <Route path="new" element={<FilSubmissionForm />} />
                <Route path="guidelines" element={<FilGuidelines />} />
                <Route path="faq" element={<FilFAQ />} />
              </Routes>
            </FeatureRoute>
          }
        />

        {/* Fractal Governance */}
        <Route path="/fractal-feed" element={<FractalFeedPage />} />

        {/* Cafe Ophelia Vocal */}
        <Route path="/cafe/:id" element={<CafeSessionPage />} />

        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}
