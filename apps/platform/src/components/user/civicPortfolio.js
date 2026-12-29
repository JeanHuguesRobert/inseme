/** JSON Feed read contract. Missing counters are unknown, not zero. */
export async function fetchCivicPortfolio(url, { signal, fetcher = fetch } = {}) {
  const response = await fetcher(url, { signal });
  if (!response.ok) {
    if (response.status === 404) throw new Error("Portefeuille indisponible sur cette instance");
    if (response.status === 403) throw new Error("Ce profil est privé");
    throw new Error("Erreur lors du chargement du portefeuille");
  }

  const feed = await response.json();
  if (
    typeof feed?.version !== "string" ||
    !feed.version.startsWith("https://jsonfeed.org/version/") ||
    !Array.isArray(feed.items)
  ) {
    throw new Error("Fil d’activité indisponible");
  }

  const stats = Object.fromEntries(
    ["posts", "propositions", "votes"].map((key) => {
      const count = feed._stats?.[key];
      return [key, Number.isSafeInteger(count) && count >= 0 ? count : null];
    })
  );
  return { feed, stats };
}
