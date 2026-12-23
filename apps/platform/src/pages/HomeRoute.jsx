/**
 * Instance-aware home:
 * - Olé Olé façade of Agent JHN (host oleole.* / ?facade=oleole)
 * - Personal Twin JHN landing
 * - Civic/default consultations
 *
 * Olé Olé is not a separate product: same Twin (twin:jhn), different service façade.
 */
import { lazy, Suspense } from "react";
import { registerSW } from "virtual:pwa-register";
import { getConfig } from "../common/config/instanceConfig.client.js";
import { isOleoleFacade } from "@inseme/brique-oleole/src/lib/facade-host.js";
import JhnLandingPage from "./JhnLandingPage";
import { isPersonalTwin } from "../lib/jhnNavigation.js";
import ConsultationsHome from "./consultations/ConsultationsHome";

const OleoleHome = lazy(() => import("@inseme/brique-oleole/src/pages/OleoleHome.jsx"));

export default function HomeRoute() {
  // Presence / discovery façade of John (same agent, service-scoped UX)
  if (isOleoleFacade()) {
    return (
      <Suspense fallback={<div className="p-8 text-center">Olé Olé…</div>}>
        <OleoleHome registerServiceWorker={registerSW} />
      </Suspense>
    );
  }

  if (
    isPersonalTwin({
      deploymentKind: getConfig("deployment_kind"),
      appProfile: getConfig("application_profile"),
      subdomain: getConfig("subdomain"),
      host: typeof window !== "undefined" ? window.location.hostname : "",
    })
  ) {
    return <JhnLandingPage />;
  }
  return <ConsultationsHome />;
}
