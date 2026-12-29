import { useState, useEffect } from "react";
import { parseFeed } from "../../lib/FeedAdapter.js";
import { fetchCivicPortfolio } from "./civicPortfolio.js";

export default function CivicPortfolio({ userId, instanceUrl, situatedInstanceId, accessToken }) {
  const situated = Boolean(situatedInstanceId);
  const url = situated
    ? "/api/civic/portfolio"
    : userId
      ? `${instanceUrl?.replace(/\/$/, "") || ""}/api/feed/activity/${encodeURIComponent(userId)}`
      : null;
  const [result, setResult] = useState(null);

  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    let active = true;
    fetchCivicPortfolio(url, {
      signal: controller.signal,
      accessToken,
      instanceId: situatedInstanceId,
    })
      .then(({ feed, stats }) => {
        const activity = parseFeed(feed).items.slice(0, 5);
        if (active)
          setResult({
            url,
            instanceId: situatedInstanceId,
            stats,
            activity,
            unconfirmed: feed._meta?.unconfirmed_wiki_revisions,
          });
      })
      .catch((err) => {
        if (active) setResult({ url, instanceId: situatedInstanceId, error: err.message });
      });
    return () => {
      active = false;
      controller.abort();
    };
  }, [url, accessToken, situatedInstanceId]);

  if (!url) return null;
  if (result?.url !== url || result?.instanceId !== situatedInstanceId) {
    return (
      <div
        className="animate-pulse h-32 bg-gray-100 rounded"
        aria-label="Chargement du portefeuille citoyen"
      ></div>
    );
  }
  const { stats, activity, error, unconfirmed } = result;

  if (error) {
    return (
      <div className="civic-portfolio bg-white dark:bg-gray-800 p-6 rounded-lg shadow-lg border border-red-200 dark:border-red-900">
        <h2 className="text-2xl font-bold mb-4 font-display text-gray-900 dark:text-white">
          Portefeuille Citoyen
        </h2>
        <div className="text-red-500 bg-red-50 dark:bg-red-900/20 p-4 rounded border border-red-100 dark:border-red-800">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="civic-portfolio bg-white dark:bg-gray-800 p-6 rounded-lg shadow-lg border border-gray-200 dark:border-gray-700">
      <h2 className="text-2xl font-bold mb-4 font-display text-gray-900 dark:text-white">
        Portefeuille Citoyen
      </h2>

      {/* Stats Grid */}
      <div className="grid grid-cols-3 gap-4 mb-8">
        {situated ? (
          <StatCard label="Révisions Wiki vérifiées" value={stats.wikiRevisions} icon="✍️" />
        ) : (
          <StatCard label="Contributions" value={stats.posts} icon="✍️" />
        )}
        <StatCard label="Propositions" value={stats.propositions} icon="💡" />
        <StatCard label="Votes" value={stats.votes} icon="🗳️" />
      </div>

      {situated && unconfirmed > 0 && (
        <p>Des inscriptions Wiki restent à rapprocher de leur preuve COP.</p>
      )}
      {/* Recent Activity */}
      <div>
        <h3 className="text-lg font-semibold mb-3 text-gray-700 dark:text-gray-300">
          Activité Récente
        </h3>
        <div className="space-y-3">
          {activity.map((item) => (
            <div key={item.id} className="text-sm border-l-2 border-blue-500 pl-3 py-1">
              <div className="text-gray-500 text-xs">
                {new Date(item.date_published).toLocaleDateString()}
              </div>
              {item.url ? (
                <a
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium hover:underline"
                >
                  {item.title}
                </a>
              ) : (
                <span className="font-medium">{item.title}</span>
              )}
              {situated && item._meta?.revision && (
                <div className="text-xs break-all">
                  Révision Git : <code>{item._meta.revision}</code>
                  <br />
                  Acte : <code>{item._meta.act_ref}</code>
                </div>
              )}
            </div>
          ))}
          {activity.length === 0 && (
            <div className="text-gray-500 italic">Aucune activité dans le fil reçu.</div>
          )}
        </div>
      </div>
    </div>
  );
}

function StatCard({ label, value, icon }) {
  return (
    <div className="text-center p-4 bg-gray-50 dark:bg-gray-700 rounded-lg">
      <div className="text-2xl mb-1">{icon}</div>
      <div className="text-xl font-bold text-gray-900 dark:text-white">{value ?? "—"}</div>
      {value === null && <div className="text-xs text-gray-500">Non renseigné</div>}
      <div className="text-xs text-gray-500 uppercase tracking-wide">{label}</div>
    </div>
  );
}
