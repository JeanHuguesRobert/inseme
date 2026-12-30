import { Link } from "react-router-dom";
import MissionForm from "../components/missions/MissionForm.jsx";
import { useTaskCreator } from "./useTaskCreator.js";

export default function MissionCreate() {
  const { submit, submitting, error } = useTaskCreator("mission");
  return (
    <main className="container mx-auto p-4">
      <Link to="/projects" className="underline">
        Retour aux missions et projets
      </Link>
      <p>
        Votre mission et son attribution seront publiques sur cette instance.{" "}
        <Link to="/profile" className="underline">
          Votre profil citoyen
        </Link>
      </p>
      <MissionForm onSave={submit} submitting={submitting} error={error} />
    </main>
  );
}
