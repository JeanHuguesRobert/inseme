import { Link, useParams } from "react-router-dom";
import TaskProjectCard from "../components/tasks/TaskProjectCard";
import { linkedProjects } from "../lib/taskDirectory.js";
import { useTaskDirectory } from "./useTaskDirectory.js";

export default function MissionDetail() {
  const { id } = useParams();
  const { directory, error } = useTaskDirectory();
  const mission = directory?.missions.find((row) => row.id === id);
  const projects = mission ? linkedProjects(directory, mission) : [];
  return (
    <main className="container mx-auto max-w-4xl space-y-4 p-4">
      <Link to="/projects" className="underline">
        Projets &amp; Actions
      </Link>
      {error ? (
        <p role="alert">{error}</p>
      ) : !directory ? (
        <p>Chargement…</p>
      ) : !mission ? (
        <p>Mission introuvable.</p>
      ) : (
        <>
          <h1 className="text-2xl font-bold">{mission.name}</h1>
          <p className="whitespace-pre-wrap">{mission.description}</p>
          <h2 className="text-xl font-bold">Projets associés</h2>
          {projects.length ? (
            projects.map((project) => (
              <TaskProjectCard
                key={project.id}
                project={project}
                linkedMission={mission}
                taskStats={null}
              />
            ))
          ) : (
            <p>Aucun projet public associé.</p>
          )}
        </>
      )}
    </main>
  );
}
