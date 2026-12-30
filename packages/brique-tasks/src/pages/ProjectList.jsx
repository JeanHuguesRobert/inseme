import { Link } from "react-router-dom";
import TaskProjectCard from "../components/tasks/TaskProjectCard";
import MissionCard from "../components/missions/MissionCard";
import { linkedMission } from "../lib/taskDirectory.js";
import { useTaskDirectory } from "./useTaskDirectory.js";

export default function ProjectList() {
  const { directory, error } = useTaskDirectory();
  return (
    <main className="container mx-auto space-y-6 p-4">
      <h1 className="text-2xl font-bold">Projets &amp; Actions</h1>
      <nav className="flex gap-4">
        <Link className="underline" to="/projects/mission/new">
          Créer une mission
        </Link>
        <Link className="underline" to="/projects/new">
          Créer un projet
        </Link>
      </nav>
      {error ? (
        <p role="alert">{error}</p>
      ) : !directory ? (
        <p>Chargement…</p>
      ) : (
        <>
          <section>
            <h2 className="text-xl font-bold mb-4">Missions publiques</h2>
            {directory.missions.length ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {directory.missions.map((mission) => (
                  <MissionCard key={mission.id} mission={mission} />
                ))}
              </div>
            ) : (
              <p>Aucune mission publique.</p>
            )}
          </section>
          <section>
            <h2 className="text-xl font-bold mb-4">Projets publics</h2>
            {directory.projects.length ? (
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {directory.projects.map((project) => (
                  <TaskProjectCard
                    key={project.id}
                    project={project}
                    linkedMission={linkedMission(directory, project)}
                    taskStats={null}
                  />
                ))}
              </div>
            ) : (
              <p>Aucun projet public.</p>
            )}
          </section>
        </>
      )}
      <Link to="/" className="underline">
        Retour à l’accueil
      </Link>
    </main>
  );
}
