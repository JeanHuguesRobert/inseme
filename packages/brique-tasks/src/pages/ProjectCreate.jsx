import { useState } from "react";
import { Link } from "react-router-dom";
import { useTaskDirectory } from "./useTaskDirectory.js";
import { useTaskCreator } from "./useTaskCreator.js";

export default function ProjectCreate() {
  const { directory, error: readError } = useTaskDirectory();
  const { submit, submitting, error } = useTaskCreator("task_project");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [missionId, setMissionId] = useState("");
  return (
    <main className="container mx-auto max-w-2xl space-y-4 p-4">
      <Link to="/projects" className="underline">
        Retour aux projets
      </Link>
      <h1 className="text-2xl font-bold">Créer un projet</h1>
      <p>
        Votre projet et son attribution seront publics.{" "}
        <Link to="/profile" className="underline">
          Votre profil citoyen
        </Link>
      </p>
      {readError ? (
        <p role="alert">{readError}</p>
      ) : !directory ? (
        <p>Chargement…</p>
      ) : (
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit({ title: title.trim(), description }, missionId || null);
          }}
        >
          <label className="block">
            Nom du projet
            <input
              className="block w-full border p-2"
              required
              value={title}
              onChange={(event) => setTitle(event.target.value)}
            />
          </label>
          <label className="block">
            Description
            <textarea
              className="block w-full border p-2"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
            />
          </label>
          <label className="block">
            Mission associée
            <select
              className="block w-full border p-2"
              value={missionId}
              onChange={(event) => setMissionId(event.target.value)}
            >
              <option value="">Aucune mission associée</option>
              {directory.missions.map((mission) => (
                <option key={mission.id} value={mission.id}>
                  {mission.name}
                </option>
              ))}
            </select>
          </label>
          {error && <p role="alert">{error}</p>}
          <button className="border p-2" disabled={submitting} type="submit">
            {submitting ? "Enregistrement…" : "Publier le projet"}
          </button>
        </form>
      )}
    </main>
  );
}
