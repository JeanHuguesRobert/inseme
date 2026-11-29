import { MarkdownViewer } from "@inseme/ui";
import { Link } from "react-router-dom";
import { useMarkdownDoc } from "../hooks/useMarkdownDoc.js";
import { getConfig } from "../common/config/instanceConfig.client.js";
import { isPersonalTwin } from "../lib/jhnNavigation.js";

const SOURCE = "https://github.com/JeanHuguesRobert/JeanHuguesRobert/blob/main/PRESS.md";

export default function JhnPressPage() {
  if (!isPersonalTwin({
    deploymentKind: getConfig("deployment_kind"),
    appProfile: getConfig("application_profile"),
    subdomain: getConfig("subdomain"),
    host: typeof window === "undefined" ? "" : window.location.hostname,
  })) return <main className="p-8">Page indisponible sur cette instance.</main>;
  return <PressDocument />;
}

function PressDocument() {
  const { content, loading, error } = useMarkdownDoc("jhn-press.md");
  return (
    <main lang="fr" className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-8">
        <nav aria-label="Dossier de presse" className="mb-6 flex flex-wrap gap-4 text-sm">
          <Link className="text-emerald-800 underline" to="/">Accueil de John</Link>
          <a className="text-emerald-800 underline" href={SOURCE}>Source canonique et historique</a>
        </nav>
        <article className="overflow-x-auto rounded-xl border border-slate-200 bg-white p-5 sm:p-8">
          {loading ? <p role="status">Chargement du dossier de presse…</p> :
            error ? <p role="alert">Projection indisponible. <a className="underline" href={SOURCE}>Consulter le dossier à sa source.</a></p> :
            <MarkdownViewer content={content} substitute={false} />}
        </article>
      </div>
    </main>
  );
}
