import React, { useState, useEffect, useRef } from "react";
import { getSupabase, getDisplayName, getInstance } from "@inseme/cop-host";
import { createPropositionWithTags } from "@inseme/cop-host";
import { validatePetitionUrl } from "@inseme/kudocracy";
import { Link } from "react-router-dom";
import { createSituatedProposal } from "../../lib/civic-proposal-creation.js";
import { PetitionUrlField } from "../common/PetitionLink";

export default function CreateProposition({ user }) {
  const instance = getInstance();
  const instanceId = instance?.instanceId;
  const civic = instance?.source === "civic-origin";
  const request = useRef(null);
  const inFlight = useRef(false);
  const [receipt, setReceipt] = useState(null);
  const [failure, setFailure] = useState(null);
  const [catalogueError, setCatalogueError] = useState(false);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState([]);
  const [selectedTags, setSelectedTags] = useState([]);
  const [newTagName, setNewTagName] = useState("");
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);

  // Petition URL state
  const [showPetitionField, setShowPetitionField] = useState(false);
  const [petitionUrl, setPetitionUrl] = useState("");
  const [petitionWarning, setPetitionWarning] = useState("");

  useEffect(() => {
    loadTags();
  }, [instanceId]);

  const loadTags = async () => {
    setTags([]);
    if (!instanceId) return;
    if (civic) {
      try {
        const response = await fetch("/api/propositions", { cache: "no-store" });
        if (!response.ok) throw new Error("catalogue unavailable");
        const rows = await response.json();
        if (
          !Array.isArray(rows) ||
          rows.some((p) => p.instance_id !== instanceId || !Array.isArray(p.tags))
        )
          throw new Error("invalid catalogue");
        setTags((prev) => [
          ...new Map([
            ...rows.flatMap((p) => p.tags.map((t) => [t.id, t])),
            ...prev.map((t) => [t.id, t]),
          ]).values(),
        ]);
        setCatalogueError(false);
      } catch {
        setCatalogueError(true);
      }
      return;
    }
    const { data, error } = await getSupabase()
      .from("tags")
      .select("*")
      .eq("instance_id", instanceId)
      .order("name");

    if (!error && data) {
      setTags(data);
    }
  };

  const handleCreateTag = async () => {
    if (!instanceId || !newTagName.trim()) return;
    if (civic) {
      const name = newTagName.trim().toLocaleLowerCase("fr");
      const item = tags.find((t) => t.name === name) || { id: "new:" + name, name };
      setTags((prev) => (prev.some((t) => t.id === item.id) ? prev : [...prev, item]));
      setSelectedTags((prev) => [...new Set([...prev, item.id])]);
      setNewTagName("");
      return;
    }

    const { data, error } = await getSupabase()
      .from("tags")
      .insert({ instance_id: instanceId, name: newTagName.toLowerCase().trim() })
      .select()
      .single();

    if (!error && data?.id && data.instance_id === instanceId) {
      setTags([...tags, data]);
      setSelectedTags([...selectedTags, data.id]);
      setNewTagName("");
    } else {
      alert("Création du sujet non confirmée");
    }
  };

  const toggleTag = (tagId) => {
    setSelectedTags((prev) =>
      prev.includes(tagId) ? prev.filter((id) => id !== tagId) : [...prev, tagId]
    );
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!title.trim() || !description.trim()) {
      alert("Veuillez remplir tous les champs obligatoires");
      return;
    }

    // Validate petition URL if provided
    if (petitionUrl.trim()) {
      const validation = validatePetitionUrl(petitionUrl);
      if (!validation.valid) {
        alert(validation.error);
        return;
      }
    }

    if (civic) {
      if (inFlight.current) return;
      inFlight.current = true;
      setLoading(true);
      setFailure(null);
      setReceipt(null);
      try {
        const { data: auth, error } = await getSupabase().auth.getSession();
        if (error || !auth?.session?.user?.id)
          throw new Error("Connectez-vous avec votre compte personnel depuis votre profil.");
        const owner = JSON.stringify([instanceId, auth.session.user.id]);
        if (request.current && request.current.owner !== owner)
          throw new Error("Le compte ou l’instance a changé. Ouvrez à nouveau le formulaire.");
        request.current ||= { owner, id: crypto.randomUUID() };
        const data = {
          title: title.trim(),
          description: description.trim(),
          tags: tags.filter((t) => selectedTags.includes(t.id)).map((t) => t.name),
          petition_url: petitionUrl.trim() || null,
        };
        const observed = await createSituatedProposal({
          instance,
          session: auth.session,
          id: request.current.id,
          data,
        });
        setReceipt(observed);
        request.current = null;
        setTitle("");
        setDescription("");
        setSelectedTags([]);
        setPetitionUrl("");
        setShowPetitionField(false);
      } catch (error) {
        setFailure(error.message || "Création non confirmée.");
      } finally {
        inFlight.current = false;
        setLoading(false);
      }
      return;
    }

    // Les tags sont optionnels: on autorise la création sans tag

    setLoading(true);

    try {
      await createPropositionWithTags({
        userId: user.id,
        userDisplayName: getDisplayName(user),
        title: title.trim(),
        description: description.trim(),
        status: "active",
        selectedTags,
        petitionUrl: petitionUrl.trim() || null,
      });

      setSuccess(true);
      setTitle("");
      setDescription("");
      setSelectedTags([]);
      setPetitionUrl("");
      setShowPetitionField(false);
      setPetitionWarning("");

      setTimeout(() => setSuccess(false), 3000);
    } catch (error) {
      console.error("Erreur lors de la création:", error);
      alert(error.propositionId ? error.message : "Création de la proposition non confirmée");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="   shadow-md p-8">
      <h2 className="text-2xl font-bold text-gray-50 mb-6">Créer une nouvelle proposition</h2>

      {civic && (
        <p>
          La proposition est publique, attribuée à votre participation dans cette instance.{" "}
          <Link className="underline" to="/profile">
            Votre profil
          </Link>
          .
        </p>
      )}
      {failure && <p role="alert">{failure}</p>}
      {receipt && (
        <section role="status" className="border p-3 space-y-2">
          <p>
            Proposition créée. Reçu COP : <code>{receipt.event_id}</code>
          </p>
          <p className="break-all">Version : {receipt.version_ref}</p>
          <Link className="underline" to={"/propositions/" + receipt.id}>
            Consulter la proposition créée
          </Link>
        </section>
      )}
      {success && (
        <div className="bg-green-50 border border-green-200 p-4 mb-6">
          <p className="text-green-800 font-semibold">Proposition créée avec succès !</p>
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <fieldset disabled={loading} className="space-y-6">
          <div>
            <label htmlFor="kudocracy-title" className="block text-gray-200 font-semibold mb-2">
              Titre de la proposition
            </label>
            <input
              id="kudocracy-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full px-4 py-2 border border-gray-300 "
              placeholder="Ex: Créer un parc public dans le centre-ville"
              required
            />
          </div>

          <div>
            <label
              htmlFor="kudocracy-description"
              className="block text-gray-200 font-semibold mb-2"
            >
              Description détaillée
            </label>
            <textarea
              id="kudocracy-description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows="6"
              className="w-full px-4 py-2 border border-gray-300 "
              placeholder="Décrivez votre proposition en détail..."
              required
            />
          </div>

          <div>
            <label className="block text-gray-200 font-semibold mb-2">
              Tags (sélectionnez ou créez)
            </label>

            {catalogueError && (
              <p role="status">Sujets existants non disponibles ; vous pouvez saisir un sujet.</p>
            )}
            <div className="flex flex-wrap gap-2 mb-3">
              {tags.map((tag) => (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => toggleTag(tag.id)}
                  className={`px-3 py-1 rounded-full text-sm font-semibold transition-colors ${
                    selectedTags.includes(tag.id)
                      ? "bg-blue-900 text-bauhaus-white"
                      : "bg-gray-800 text-gray-200 hover:bg-gray-500"
                  }`}
                >
                  {tag.name}
                </button>
              ))}
            </div>

            <div className="flex gap-2">
              <input
                type="text"
                value={newTagName}
                onChange={(e) => setNewTagName(e.target.value)}
                className="flex-1 px-4 py-2 border border-gray-300 "
                placeholder="Créer un nouveau tag..."
              />
              <button
                type="button"
                onClick={handleCreateTag}
                className="px-4 py-2 bg-gray-600 text-bauhaus-white hover:bg-gray-700"
              >
                Créer
              </button>
            </div>
          </div>

          {/* Petition URL Section */}
          <div className="border-t border-gray-700 pt-4">
            <PetitionUrlField
              value={petitionUrl}
              onChange={(value, warning) => {
                setPetitionUrl(value);
                setPetitionWarning(warning);
              }}
              show={showPetitionField}
              onToggle={setShowPetitionField}
              warning={petitionWarning}
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-3 bg-blue-900 text-bauhaus-white font-bold hover:bg-blue-800 disabled:opacity-50"
          >
            {loading ? "Création en cours..." : "Créer la proposition"}
          </button>
        </fieldset>
      </form>
    </div>
  );
}
