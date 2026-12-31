import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import MarkdownViewer from "../../../../packages/ui/src/components/MarkdownViewer.jsx";
import { useSupabase } from "../contexts/SupabaseContext.jsx";
import { readCivicSocial } from "../lib/civicSocial.js";

const byDate = (a, b) => (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);
const titleOf = (post) => post.metadata?.title || "Publication";
const dateOf = (row) =>
  row.created_at ? new Date(row.created_at).toLocaleDateString("fr-FR") : "Date non renseignée";

export function CivicSocialDevelopment({ title }) {
  return (
    <main className="mx-auto max-w-3xl space-y-4 p-6">
      <Link to="/social" className="underline">
        Réseau social
      </Link>
      <h1 className="text-3xl font-bold">{title}</h1>
      <p>En développement</p>
      <p>
        <Link to="/profile" className="underline">
          Votre participation
        </Link>
      </p>
    </main>
  );
}

export default function CivicSocial({ instance, mode = "social" }) {
  const { supabase } = useSupabase();
  const { id, name } = useParams();
  const [params] = useSearchParams();
  const groupId = mode === "group" ? id : mode === "social" ? params.get("groupId") : null;
  const postId = mode === "post" ? id : null;
  const gazette =
    mode === "gazette" ? name || "global" : mode === "social" ? params.get("gazette") : null;
  const key = JSON.stringify([instance?.instanceId, groupId, postId, gazette]);
  const [snapshot, setResult] = useState(null);
  const result = snapshot?.key === key ? snapshot : null;
  const [search, setSearch] = useState("");
  useEffect(() => {
    let active = true;
    setResult(null);
    if (supabase)
      readCivicSocial(supabase, instance, { groupId, postId, gazette }).then(
        (data) => {
          if (active) setResult({ key, data });
        },
        (error) => {
          if (active) setResult({ key, error: error.message });
        }
      );
    return () => {
      active = false;
    };
  }, [supabase, instance, groupId, postId, gazette, key]);
  const data = result?.data;
  const heading =
    mode === "group"
      ? data?.groups?.[0]?.name || "Groupe"
      : mode === "post"
        ? data?.post
          ? titleOf(data.post)
          : "Publication"
        : mode === "groups"
          ? "Groupes et communautés"
          : mode === "gazette"
            ? "La Gazette"
            : "Réseau social citoyen";
  const matches = (text) =>
    String(text || "")
      .toLocaleLowerCase()
      .includes(search.toLocaleLowerCase());
  const tab = params.get("tab");
  const groups = (data?.groups || []).filter((g) => matches(g.name) || matches(g.description));
  const posts = (data?.posts || [])
    .filter((p) => matches(titleOf(p)) || matches(p.content))
    .sort(byDate);
  const reactions = (type, id) =>
    (data?.reactions || []).filter((r) => r.target_type === type && r.target_id === id);
  return (
    <main className="mx-auto max-w-4xl space-y-5 p-6">
      <nav className="flex flex-wrap gap-4">
        <Link to="/social" className="underline">
          Réseau social
        </Link>
        <Link to="/groups" className="underline">
          Groupes
        </Link>
        <Link to="/gazette" className="underline">
          Gazette
        </Link>
        <Link to="/users" className="underline">
          Usagers
        </Link>
        <Link to="/subscriptions" className="underline">
          Abonnements
        </Link>
      </nav>
      <h1 className="text-3xl font-bold">{heading}</h1>
      <p>{instance?.displayName}</p>
      {result?.error ? (
        <p role="alert">{result.error}</p>
      ) : !data ? (
        <p>Chargement…</p>
      ) : mode === "post" ? (
        data.post ? (
          <>
            <p>
              {dateOf(data.post)}
              {data.post.group_id && (
                <>
                  {" "}
                  ·{" "}
                  <Link to={"/groups/" + data.post.group_id} className="underline">
                    Voir le groupe
                  </Link>
                </>
              )}
            </p>
            <MarkdownViewer content={data.post.content} substitute={false} />
            <p>
              {reactions("post", data.post.id)
                .map((r) => r.emoji)
                .join(" ")}
            </p>
            <h2 className="text-xl font-semibold">Commentaires</h2>
            {data.comments.length ? (
              data.comments
                .slice()
                .sort((a, b) => -byDate(a, b))
                .map((c) => (
                  <article key={c.id} className="border rounded p-3">
                    <p>{dateOf(c)}</p>
                    <MarkdownViewer content={c.content} substitute={false} />
                    <p>
                      {reactions("comment", c.id)
                        .map((r) => r.emoji)
                        .join(" ")}
                    </p>
                  </article>
                ))
            ) : (
              <p>Aucun commentaire publié.</p>
            )}
            <p>Contribution, abonnement et attribution publique : en développement.</p>
          </>
        ) : (
          <p>Publication indisponible dans cette instance.</p>
        )
      ) : mode === "group" && !data.groups.length ? (
        <p>Groupe indisponible dans cette instance.</p>
      ) : (
        <>
          {mode === "group" && (
            <MarkdownViewer content={data.groups[0].description} substitute={false} />
          )}
          <label className="block">
            Rechercher{" "}
            <input
              className="border rounded p-2"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          {(mode === "groups" ||
            (mode === "social" && !groupId && tab !== "posts" && !gazette)) && (
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">Groupes</h2>
              {groups.length ? (
                groups.map((g) => (
                  <article key={g.id} className="border rounded p-3">
                    <Link to={"/groups/" + g.id} className="font-semibold underline">
                      {g.name}
                    </Link>
                    {g.description && <p className="line-clamp-2">{g.description}</p>}
                  </article>
                ))
              ) : (
                <p>Aucun groupe publié.</p>
              )}
            </section>
          )}
          {mode !== "groups" && tab !== "groups" && (
            <section className="space-y-3">
              <h2 className="text-xl font-semibold">Publications</h2>
              {posts.length ? (
                posts.map((p) => (
                  <article key={p.id} className="border rounded p-3">
                    <Link to={"/posts/" + p.id} className="font-semibold underline">
                      {titleOf(p)}
                    </Link>
                    <p>{dateOf(p)}</p>
                    <p className="line-clamp-3">{p.content}</p>
                  </article>
                ))
              ) : (
                <p>Aucune publication.</p>
              )}
            </section>
          )}
          <p>Création et participation : en développement.</p>
        </>
      )}
    </main>
  );
}
